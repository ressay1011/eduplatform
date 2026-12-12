/** PanelService: módulos por permiso y pendientes reales. */
import { describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '@eduplatform/database';
import { PanelService, type ActorPanel } from '../panel.service';
import type { PanelRepository } from '../panel.repository';

const ACTOR: ActorPanel = {
  colegioId: 'c1',
  usuarioId: 'u1',
  esAdmin: true,
  permisos: [],
  tipo: 'colegio',
};

const PERFIL = {
  nombre: 'Luz Coordinadora',
  rol: 'Coordinador',
  tipoPersona: 'EMPLEADO',
  esAdmin: true,
  colegioNombre: 'Juana Arias',
  colegioCodigo: 'juanaarias',
  onboardingCompletado: true,
};

function servicio(parcial: Partial<PanelRepository> = {}) {
  const repo = {
    perfil: vi.fn(async (_ctx: TenantContext) => PERFIL),
    metricas: vi.fn(async () => ({
      estudiantes: 8,
      empleados: 3,
      grupos: 3,
      sedes: 1,
      cargas: 3,
      asistenciaHoy: 0,
      notasRegistradas: 9,
      evaluaciones: 3,
    })),
    periodoActual: vi.fn(async () => ({
      id: 'per-1',
      anioLectivoId: 'anio-1',
      numero: 1,
      nombre: 'Período 1',
      fechaInicio: '2026-02-01',
      fechaFin: '2026-04-30',
      fechaAperturaNotas: '2026-02-01',
      fechaCierreNotas: '2026-04-30',
      estado: 'ACTIVO' as const,
    })),
    pendientes: vi.fn(async () => ({
      cargasSinPlanilla: 2,
      gruposSinHorario: 1,
      solicitudesRecuperacion: 1,
    })),
    estudiantesDeDocente: vi.fn(async () => 0),
    ...parcial,
  };
  const service = new PanelService(repo as unknown as PanelRepository);
  return { service, repo };
}

describe('PanelService', () => {
  it('oculta el panel si el usuario no existe en el colegio', async () => {
    const { service } = servicio({ perfil: vi.fn(async () => null) });
    await expect(service.resumen(ACTOR)).rejects.toMatchObject({ status: 404 });
  });

  it('devuelve pendientes de planillas y horarios con cifras reales', async () => {
    const { service } = servicio();
    const resumen = await service.resumen(ACTOR);
    expect(resumen.pendientes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'planillas', detalle: expect.stringContaining('2') }),
        expect.objectContaining({ id: 'horarios', detalle: expect.stringContaining('1') }),
      ]),
    );
  });

  it('muestra las solicitudes de acceso solo al admin', async () => {
    const { service } = servicio();
    const admin = await service.resumen(ACTOR);
    expect(admin.pendientes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'recuperaciones',
          ruta: '/dashboard/usuarios#solicitudes',
        }),
      ]),
    );

    const docente = await service.resumen({
      ...ACTOR,
      esAdmin: false,
      permisos: ['calificaciones.ver_propias'],
    });
    expect(docente.pendientes.map((p) => p.id)).not.toContain('recuperaciones');
  });

  it('un admin ve todos los módulos, incluido el portal', async () => {
    const { service } = servicio();
    const resumen = await service.resumen(ACTOR);
    expect(resumen.modulos.map((modulo) => modulo.id)).toContain('portal');
    expect(resumen.metricas.find((metrica) => metrica.id === 'estudiantes')?.valor).toBe('8');
  });

  it('un docente solo ve sus módulos y sus estudiantes', async () => {
    const { service, repo } = servicio({ estudiantesDeDocente: vi.fn(async () => 14) });
    const resumen = await service.resumen({
      ...ACTOR,
      esAdmin: false,
      permisos: ['calificaciones.ver_propias'],
    });
    expect(resumen.modulos.map((modulo) => modulo.id)).toEqual(
      expect.arrayContaining(['calificaciones']),
    );
    expect(resumen.modulos.map((modulo) => modulo.id)).not.toContain('usuarios');
    expect(repo.estudiantesDeDocente).toHaveBeenCalled();
  });
});
