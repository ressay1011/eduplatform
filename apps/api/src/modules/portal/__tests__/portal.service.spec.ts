/** Reglas del Portal: solo el estudiante vinculado a la cuenta. */
import { describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@eduplatform/database';
import { PortalService, type ActorPortal } from '../portal.service';
import type { PortalRepository } from '../portal.repository';

const ACTOR: ActorPortal = { colegioId: 'c1', usuarioId: 'u1' };

function resumen() {
  return {
    estudiante: {
      id: 'e1',
      nombres: 'Ana',
      apellidos: 'Gómez',
      numeroDocumento: '123',
      grupoId: 'g1',
      grupoNombre: '6A',
      gradoNombre: '6°',
      sedeNombre: 'Principal',
    },
    periodo: null,
    periodos: [],
    notas: [],
    promedio: null,
    nivel: null,
    horario: [],
    asistencia: [],
    certificados: [],
  };
}

function servicio(parcial: Partial<PortalRepository> = {}) {
  const repo = {
    estudiantesDe: vi.fn(async (_ctx: TenantContext, _id: string) => [resumen().estudiante]),
    resumen: vi.fn(async (_ctx: TenantContext, _e: string, _p: string | null) => resumen()),
    ...parcial,
  };
  const audit = { registrar: vi.fn(async () => undefined) };
  const service = new PortalService(
    repo as unknown as PortalRepository,
    audit as unknown as ConstructorParameters<typeof PortalService>[1],
  );
  return { service, repo, audit };
}

describe('PortalService', () => {
  it('lista solo los estudiantes vinculados al usuario', async () => {
    const { service, repo } = servicio();
    await service.estudiantes(ACTOR);
    expect(repo.estudiantesDe).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1' }),
      'u1',
    );
  });

  it('oculta un estudiante ajeno con 404', async () => {
    const { service } = servicio({ resumen: vi.fn(async () => null) });
    await expect(service.resumen(ACTOR, 'ajeno', null)).rejects.toMatchObject({ status: 404 });
  });

  it('audita la consulta del portal', async () => {
    const { service, audit } = servicio();
    await expect(service.resumen(ACTOR, 'e1', null)).resolves.toMatchObject({
      estudiante: { id: 'e1' },
    });
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ entidad: 'portal_estudiante', entidadId: 'e1' }),
    );
  });
});
