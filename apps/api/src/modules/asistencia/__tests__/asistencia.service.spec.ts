/** Reglas de Asistencia: grupo y matrícula antes de escribir. */
import { describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@eduplatform/database';
import { AsistenciaService, type ActorAsistencia } from '../asistencia.service';
import type { AsistenciaRepository } from '../asistencia.repository';

const ACTOR: ActorAsistencia = { colegioId: 'c1', usuarioId: 'u1', puedeVerTodos: true };

function servicio(parcial: Partial<AsistenciaRepository> = {}) {
  const repo = {
    planilla: vi.fn(async () => ({
      grupoId: 'g1',
      grupoNombre: '6A',
      fecha: '2026-11-23',
      estudiantes: [],
      resumen: { presentes: 0, ausentes: 0, justificados: 0, tarde: 0, sinRegistrar: 0 },
    })),
    grupoExiste: vi.fn(async (_ctx: TenantContext, _id: string) => true),
    estudianteEnGrupo: vi.fn(async (_ctx: TenantContext, _e: string, _g: string) => true),
    docenteDictaGrupo: vi.fn(async (_ctx: TenantContext, _d: string, _g: string) => true),
    guardar: vi.fn(async () => undefined),
    ...parcial,
  };
  const audit = { registrar: vi.fn(async () => undefined) };
  const service = new AsistenciaService(
    repo as unknown as AsistenciaRepository,
    audit as unknown as ConstructorParameters<typeof AsistenciaService>[1],
  );
  return { service, repo, audit };
}

const DATOS = {
  grupoId: 'g1',
  fecha: '2026-11-23',
  registros: [{ estudianteId: 'e1', estado: 'PRESENTE' as const }],
};

describe('AsistenciaService', () => {
  it('devuelve 404 si el grupo no existe en el colegio', async () => {
    const { service } = servicio({ grupoExiste: vi.fn(async () => false) });
    await expect(service.guardar(ACTOR, DATOS)).rejects.toMatchObject({ status: 404 });
  });

  it('rechaza un estudiante que no pertenece al grupo', async () => {
    const { service, repo } = servicio({ estudianteEnGrupo: vi.fn(async () => false) });
    await expect(service.guardar(ACTOR, DATOS)).rejects.toMatchObject({ status: 400 });
    expect(repo.guardar).not.toHaveBeenCalled();
  });

  it('guarda la lista y audita con la fecha', async () => {
    const { service, audit } = servicio();
    await expect(service.guardar(ACTOR, DATOS)).resolves.toEqual({ guardadas: 1 });
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ entidad: 'asistencias_diarias', entidadId: 'g1' }),
    );
  });

  it('un docente no puede consultar un grupo que no dicta', async () => {
    const { service } = servicio({ docenteDictaGrupo: vi.fn(async () => false) });
    await expect(
      service.consultar({ ...ACTOR, puedeVerTodos: false }, { grupoId: 'g1', fecha: '2026-11-23' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('consulta la planilla del grupo', async () => {
    const { service } = servicio();
    await expect(
      service.consultar(ACTOR, { grupoId: 'g1', fecha: '2026-11-23' }),
    ).resolves.toMatchObject({ grupoNombre: '6A' });
  });
});
