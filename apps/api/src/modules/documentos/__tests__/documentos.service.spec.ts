/** Reglas de Documentos: plantilla activa, estudiante del colegio y detalle. */
import { describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@eduplatform/database';
import type { CertificadoDetalle } from '@eduplatform/types';
import { DocumentosService, type ActorDocumentos } from '../documentos.service';
import type { DocumentosRepository } from '../documentos.repository';

const ACTOR: ActorDocumentos = { colegioId: 'c1', usuarioId: 'u1' };
const PLANTILLA = {
  id: 'p1',
  tipo: 'ESTUDIO' as const,
  nombre: 'Certificado de estudio',
  contenidoHtml: '<p>Hola</p>',
  activa: true,
};

const DETALLE: CertificadoDetalle = {
  id: 'cert-1',
  tipo: 'ESTUDIO',
  estado: 'VIGENTE',
  nombrePlantilla: 'Certificado de estudio',
  contenidoHtml: '<p>Hola</p>',
  colegio: 'I.E.T.D. Juana Arias de Benavides',
  estudiante: 'Ana María Pérez',
  codigoVerificacion: 'AXKL9z9OGVMy',
  consecutivo: '2026-000001',
  fechaGeneracion: '2026-11-23T13:41:24.000Z',
  pdfUrl: null,
};

function servicio(parcial: Partial<DocumentosRepository> = {}) {
  const repo = {
    plantilla: vi.fn(async (_ctx: TenantContext, _id: string) => PLANTILLA),
    estudianteExiste: vi.fn(async (_ctx: TenantContext, _id: string) => true),
    anioExiste: vi.fn(async (_ctx: TenantContext, _id: string) => true),
    emitir: vi.fn(async () => ({
      id: 'cert-1',
      codigoVerificacion: 'codigo-1',
      consecutivo: '2026-000001',
    })),
    listar: vi.fn(async () => []),
    detalle: vi.fn(async () => DETALLE),
    anular: vi.fn(async () => ({ id: 'cert-1', estado: 'ANULADO' as const })),
    verificar: vi.fn(async () => null),
    ...parcial,
  };
  const audit = { registrar: vi.fn(async () => undefined) };
  const service = new DocumentosService(
    repo as unknown as DocumentosRepository,
    audit as unknown as ConstructorParameters<typeof DocumentosService>[1],
  );
  return { service, repo, audit };
}

const EMITIR = { plantillaId: 'p1', estudianteId: 'e1' };

describe('DocumentosService', () => {
  it('no emite con una plantilla inexistente', async () => {
    const { service } = servicio({ plantilla: vi.fn(async () => null) });
    await expect(service.emitir(ACTOR, EMITIR)).rejects.toMatchObject({ status: 404 });
  });

  it('no emite con una plantilla inactiva', async () => {
    const { service } = servicio({
      plantilla: vi.fn(async () => ({ ...PLANTILLA, activa: false })),
    });
    await expect(service.emitir(ACTOR, EMITIR)).rejects.toMatchObject({ status: 409 });
  });

  it('no emite para un estudiante de otro colegio', async () => {
    const { service } = servicio({ estudianteExiste: vi.fn(async () => false) });
    await expect(service.emitir(ACTOR, EMITIR)).rejects.toMatchObject({ status: 404 });
  });

  it('emite, audita y devuelve el código y el folio', async () => {
    const { service, audit } = servicio();
    await expect(service.emitir(ACTOR, EMITIR)).resolves.toEqual({
      id: 'cert-1',
      codigoVerificacion: 'codigo-1',
      consecutivo: '2026-000001',
    });
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ entidad: 'certificados', entidadId: 'cert-1' }),
    );
  });

  it('oculta un certificado que no existe en el colegio', async () => {
    const { service } = servicio({ detalle: vi.fn(async () => null) });
    await expect(service.detalle(ACTOR, 'ajeno')).rejects.toMatchObject({ status: 404 });
  });

  it('no anula un certificado inexistente en el colegio', async () => {
    const { service } = servicio({ detalle: vi.fn(async () => null) });
    await expect(
      service.anular(ACTOR, 'ajeno', { motivo: 'error de emisión' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('no vuelve a anular un certificado ya anulado', async () => {
    const { service } = servicio({
      detalle: vi.fn(async () => ({ ...DETALLE, estado: 'ANULADO' as const })),
    });
    await expect(
      service.anular(ACTOR, 'cert-1', { motivo: 'error de emisión' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('anula, audita el antes/después y devuelve el estado', async () => {
    const { service, repo, audit } = servicio();
    await expect(service.anular(ACTOR, 'cert-1', { motivo: 'error de emisión' })).resolves.toEqual({
      id: 'cert-1',
      estado: 'ANULADO',
    });
    expect(repo.anular).toHaveBeenCalledWith(expect.anything(), 'cert-1', 'error de emisión', 'u1');
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        accion: 'UPDATE',
        entidad: 'certificados',
        entidadId: 'cert-1',
        metadata: expect.objectContaining({ motivo: 'certificado anulado' }),
      }),
    );
  });

  it('responde 409 si otra petición anuló el certificado primero', async () => {
    const { service } = servicio({ anular: vi.fn(async () => null) });
    await expect(
      service.anular(ACTOR, 'cert-1', { motivo: 'error de emisión' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('devuelve null cuando el código público no existe', async () => {
    const { service } = servicio({ verificar: vi.fn(async () => null) });
    await expect(service.verificar('AXKL9z9OGVMy')).resolves.toBeNull();
  });
});
