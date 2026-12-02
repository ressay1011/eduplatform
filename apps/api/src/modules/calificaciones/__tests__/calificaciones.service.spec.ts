/**
 * CalificacionesService — reglas que no dependen de Postgres: acceso a la
 * carga, período cerrado y pertenencia de evaluaciones/estudiantes.
 */
import { describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@eduplatform/database';
import type { CargaAcademica, PlanillaCalificacion } from '@eduplatform/types';
import { CalificacionesService, type ActorCalificaciones } from '../calificaciones.service';
import type { CalificacionesRepository } from '../calificaciones.repository';

const ACTOR: ActorCalificaciones = {
  colegioId: 'c1',
  usuarioId: 'docente-1',
  esAdmin: false,
  puedeVerTodas: false,
};

const CARGA: CargaAcademica = {
  id: 'carga-1',
  anioLectivoId: 'anio-1',
  docenteId: 'docente-1',
  docenteNombre: 'Camila Rojas',
  asignaturaId: 'asig-1',
  asignaturaNombre: 'Matemáticas 6',
  areaId: 'area-1',
  areaNombre: 'Matemáticas',
  grupoId: 'grupo-1',
  grupoNombre: '6° A',
  sedeNombre: 'Principal',
  jornada: 'MANANA',
};

const PLANILLA: PlanillaCalificacion = {
  carga: CARGA,
  periodo: {
    id: 'periodo-1',
    anioLectivoId: 'anio-1',
    numero: 1,
    nombre: 'Período 1',
    fechaInicio: '2026-02-02',
    fechaFin: '2026-04-24',
    fechaAperturaNotas: '2026-02-02',
    fechaCierreNotas: '2026-04-24',
    estado: 'ACTIVO',
  },
  evaluaciones: [],
  estudiantes: [],
};

function servicio(parcial: Partial<CalificacionesRepository> = {}) {
  const repo = {
    cargaPorId: vi.fn(async (_ctx: TenantContext, _id: string) => CARGA),
    planilla: vi.fn(async () => PLANILLA),
    periodo: vi.fn(async () => PLANILLA.periodo),
    evaluacionPertenece: vi.fn(async () => true),
    estudianteEnGrupo: vi.fn(async () => true),
    reabrirPeriodo: vi.fn(async () => undefined),
    crearEvaluacion: vi.fn(async () => ({ id: 'eval-1' })),
    guardarNotas: vi.fn(async () => undefined),
    ...parcial,
  };
  const audit = { registrar: vi.fn(async () => undefined) };
  const service = new CalificacionesService(
    repo as unknown as CalificacionesRepository,
    audit as unknown as ConstructorParameters<typeof CalificacionesService>[1],
  );
  return { service, repo, audit };
}

describe('CalificacionesService', () => {
  it('un docente no puede leer la planilla de otro docente', async () => {
    const { service } = servicio({
      cargaPorId: vi.fn(async () => ({ ...CARGA, docenteId: 'otro' })),
    });
    await expect(service.planilla(ACTOR, 'carga-1', 'periodo-1')).rejects.toMatchObject({
      status: 403,
    });
  });

  it('devuelve 404 si la carga no existe', async () => {
    const { service } = servicio({ cargaPorId: vi.fn(async () => null) });
    await expect(service.planilla(ACTOR, 'carga-x', 'periodo-1')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('no crea evaluaciones en un período cerrado', async () => {
    const { service } = servicio({
      periodo: vi.fn(async () => ({ ...PLANILLA.periodo, estado: 'CERRADO' as const })),
    });
    await expect(
      service.crearEvaluacion(ACTOR, 'carga-1', {
        periodoId: 'periodo-1',
        nombre: 'Taller',
        porcentaje: 20,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('rechaza una evaluación que no pertenece a la carga', async () => {
    const { service } = servicio({ evaluacionPertenece: vi.fn(async () => false) });
    await expect(
      service.guardarNotas(ACTOR, 'carga-1', {
        periodoId: 'periodo-1',
        notas: [{ evaluacionId: 'ajena', estudianteId: 'e1', nota: 4.0 }],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rechaza un estudiante que no está matriculado en el grupo', async () => {
    const { service } = servicio({ estudianteEnGrupo: vi.fn(async () => false) });
    await expect(
      service.guardarNotas(ACTOR, 'carga-1', {
        periodoId: 'periodo-1',
        notas: [{ evaluacionId: 'eval-1', estudianteId: 'ajeno', nota: 4.0 }],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('reabre un período cerrado y lo audita', async () => {
    const { service, repo, audit } = servicio();
    await expect(service.reabrirPeriodo(ACTOR, 'periodo-1')).resolves.toEqual({
      id: 'periodo-1',
    });
    expect(repo.reabrirPeriodo).toHaveBeenCalledWith(
      expect.objectContaining({ colegioId: 'c1' }),
      'periodo-1',
    );
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'UPDATE', entidad: 'periodos' }),
    );
  });

  it('guarda las notas válidas y audita', async () => {
    const { service, audit, repo } = servicio();
    const resultado = await service.guardarNotas(ACTOR, 'carga-1', {
      periodoId: 'periodo-1',
      notas: [{ evaluacionId: 'eval-1', estudianteId: 'e1', nota: 4.2 }],
    });
    expect(resultado.guardadas).toBe(1);
    expect(repo.guardarNotas).toHaveBeenCalled();
    expect(audit.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'UPDATE', entidad: 'calificaciones' }),
    );
  });
});
