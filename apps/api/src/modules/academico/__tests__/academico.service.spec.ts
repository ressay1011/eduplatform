/** Reglas de Académico que no dependen de Postgres. */
import { describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@eduplatform/database';
import type { AnioAcademico } from '@eduplatform/types';
import { AcademicoService, type ActorAcademico } from '../academico.service';
import type { AcademicoRepository } from '../academico.repository';

const ACTOR: ActorAcademico = { colegioId: 'c1', usuarioId: 'u1' };
const ANIO: AnioAcademico = {
  id: 'anio-1',
  anio: 2026,
  fechaInicio: '2026-02-01',
  fechaFin: '2026-11-30',
  estado: 'ACTIVO',
};

function servicio(parcial: Partial<AcademicoRepository> = {}) {
  const repo = {
    anioActivo: vi.fn(async (_ctx: TenantContext) => ANIO),
    anioPorId: vi.fn(async (_ctx: TenantContext, _id: string) => ANIO),
    crearAnio: vi.fn(async () => ANIO),
    activarAnio: vi.fn(async () => undefined),
    crearPeriodo: vi.fn(async () => ({ id: 'periodo-1' })),
    crearGrupo: vi.fn(async () => ({ id: 'grupo-1' })),
    eliminarGrupo: vi.fn(async () => true),
    eliminarCarga: vi.fn(async () => true),
    ...parcial,
  };
  const audit = { registrar: vi.fn(async () => undefined) };
  const service = new AcademicoService(
    repo as unknown as AcademicoRepository,
    audit as unknown as ConstructorParameters<typeof AcademicoService>[1],
  );
  return { service, repo, audit };
}

describe('AcademicoService', () => {
  it('no crea un grupo si el colegio no tiene año activo', async () => {
    const { service } = servicio({ anioActivo: vi.fn(async () => null) });
    await expect(
      service.crearGrupo(ACTOR, {
        sedeId: 's1',
        gradoId: 'g1',
        letra: 'A',
        jornada: 'MANANA',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('no activa un año que no existe en el colegio', async () => {
    const { service } = servicio({ anioPorId: vi.fn(async () => null) });
    await expect(service.activarAnio(ACTOR, 'ajeno')).rejects.toMatchObject({ status: 404 });
  });

  it('valida que el período empiece antes de terminar', async () => {
    const { service } = servicio();
    await expect(
      service.crearPeriodo(ACTOR, {
        numero: 1,
        nombre: 'Período 1',
        fechaInicio: '2026-05-01',
        fechaFin: '2026-04-01',
        fechaAperturaNotas: '2026-05-01',
        fechaCierreNotas: '2026-04-01',
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('traduce una FK en un conflicto al eliminar un grupo con matrículas', async () => {
    const { service } = servicio({
      eliminarGrupo: vi.fn(async () => {
        throw Object.assign(new Error('fk'), { code: '23503' });
      }),
    });
    await expect(service.eliminarGrupo(ACTOR, 'grupo-1')).rejects.toMatchObject({ status: 409 });
  });

  it('audita el alta de período', async () => {
    const { service, audit } = servicio();
    await service.crearPeriodo(ACTOR, {
      numero: 1,
      nombre: 'Período 1',
      fechaInicio: '2026-02-01',
      fechaFin: '2026-04-30',
      fechaAperturaNotas: '2026-02-01',
      fechaCierreNotas: '2026-04-30',
    });
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'CREATE', entidad: 'periodos' }),
    );
  });
});
