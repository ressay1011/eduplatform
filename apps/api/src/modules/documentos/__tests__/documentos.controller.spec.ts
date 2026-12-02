/**
 * El código público se valida en el borde: un valor truncado no puede llegar
 * a la consulta cross-tenant (isPlatformAdmin) del repositorio.
 */
import { describe, expect, it, vi } from 'vitest';
import type { CertificadoVerificacion } from '@eduplatform/types';
import type { AuthContext } from '../../auth/auth.types';
import { DocumentosController } from '../documentos.controller';
import type { DocumentosService } from '../documentos.service';

const FILA: CertificadoVerificacion = {
  valido: true,
  estado: 'VIGENTE',
  codigo: 'AXKL9z9OGVMy',
  tipo: 'ESTUDIO',
  nombre: 'Certificado de estudio',
  colegio: 'I.E.T.D. Juana Arias de Benavides',
  colegioCorto: 'I.E.T.D. Juana Arias de Benavides',
  estudiante: 'Ana María Pérez',
  documento: 'CC ***4050',
  fechaGeneracion: '2026-11-23T13:41:24.000Z',
  consecutivo: '2026-000001',
  fechaAnulacion: null,
};

// SAFETY: fixture mínimo; `actor()` solo lee `tipo`, `colegio.id` y `usuario.id`.
const AUTH = {
  tipo: 'colegio',
  colegio: { id: 'c1' },
  usuario: { id: 'u1' },
} as unknown as AuthContext;

function controlador(
  fila: CertificadoVerificacion | null,
  anular: (
    id: string,
    dto: { motivo: string },
  ) => Promise<{ id: string; estado: 'ANULADO' }> = vi.fn(async () => ({
    id: 'cert-1',
    estado: 'ANULADO' as const,
  })),
) {
  const verificar = vi.fn(async () => fila);
  const anularMock = vi.fn(anular);
  const controller = new DocumentosController({
    verificar,
    anular: anularMock,
  } as unknown as DocumentosService);
  return { controller, verificar, anular: anularMock };
}

describe('DocumentosController · verificar', () => {
  it('rechaza un código truncado sin consultar el repositorio', async () => {
    const { controller, verificar } = controlador(FILA);

    await expect(controller.verificar('AXKL9z9OGVM')).rejects.toThrow();
    expect(verificar).not.toHaveBeenCalled();
  });

  it('consulta un código válido y devuelve el contrato', async () => {
    const { controller, verificar } = controlador(FILA);

    await expect(controller.verificar('AXKL9z9OGVMy')).resolves.toEqual({
      success: true,
      data: FILA,
    });
    expect(verificar).toHaveBeenCalledWith('AXKL9z9OGVMy');
  });

  it('404 cuando el código válido no existe', async () => {
    const { controller } = controlador(null);

    await expect(controller.verificar('AXKL9z9OGVMy')).rejects.toMatchObject({ status: 404 });
  });
});

describe('DocumentosController · anular', () => {
  const ID = '11111111-1111-4111-8111-111111111111';

  it('rechaza un id que no es UUID sin llegar al servicio', async () => {
    const { controller, anular } = controlador(FILA);

    await expect(controller.anular(AUTH, 'abc', { motivo: 'error de emisión' })).rejects.toThrow();
    expect(anular).not.toHaveBeenCalled();
  });

  it('pasa el motivo y devuelve el estado anulado', async () => {
    const { controller, anular } = controlador(FILA);

    await expect(controller.anular(AUTH, ID, { motivo: 'error de emisión' })).resolves.toEqual({
      success: true,
      data: { id: 'cert-1', estado: 'ANULADO' },
    });
    expect(anular).toHaveBeenCalledWith({ colegioId: 'c1', usuarioId: 'u1' }, ID, {
      motivo: 'error de emisión',
    });
  });
});
