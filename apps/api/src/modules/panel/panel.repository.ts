/**
 * PanelRepository — métricas del inicio por rol.
 * Las métricas son conteos reales del colegio, no datos de ejemplo.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  aniosLectivos,
  asistenciasDiarias,
  auditLog,
  calificaciones,
  colegios,
  docentesAsignaturasGrupos,
  estudiantes,
  evaluaciones,
  grupos,
  matriculas,
  periodos,
  roles,
  sedes,
  solicitudesRecuperacion,
  usuarios,
} from '@eduplatform/database';
import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { hoyLocal, type AuditoriaEntrada, type PeriodoAcademico } from '@eduplatform/types';
import { BaseRepository } from '../../shared/base.repository';

export interface PerfilPanel {
  nombre: string;
  rol: string;
  tipoPersona: string | null;
  esAdmin: boolean;
  colegioNombre: string;
  colegioCodigo: string;
  onboardingCompletado: boolean;
}

export interface MetricasPanel {
  estudiantes: number;
  empleados: number;
  grupos: number;
  sedes: number;
  cargas: number;
  asistenciaHoy: number;
  notasRegistradas: number;
  evaluaciones: number;
}

@Injectable()
export class PanelRepository extends BaseRepository {
  async perfil(ctx: TenantContext): Promise<PerfilPanel | null> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({
          nombre: sql<string>`trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos}))`,
          rol: roles.nombre,
          tipoPersona: roles.tipoPersona,
          esAdmin: usuarios.esAdmin,
          colegioNombre: colegios.nombre,
          colegioCodigo: colegios.codigo,
          onboardingCompletado: sql<boolean>`${colegios.onboardingCompletadoEn} is not null`,
        })
        .from(usuarios)
        .innerJoin(colegios, eq(colegios.id, usuarios.colegioId))
        .leftJoin(roles, eq(roles.id, usuarios.rolId))
        .where(
          and(
            eq(usuarios.colegioId, ctx.colegioId),
            eq(usuarios.id, ctx.userId ?? '00000000-0000-0000-0000-000000000000'),
          ),
        )
        .limit(1);
      return (fila as PerfilPanel | undefined) ?? null;
    });
  }

  async periodoActual(ctx: TenantContext): Promise<PeriodoAcademico | null> {
    return this.withTenant(ctx, async (tx) => {
      const [anio] = await tx
        .select({ id: aniosLectivos.id })
        .from(aniosLectivos)
        .where(and(eq(aniosLectivos.colegioId, ctx.colegioId), eq(aniosLectivos.estado, 'ACTIVO')))
        .limit(1);
      if (anio === undefined) return null;
      const filas = await tx
        .select({
          id: periodos.id,
          anioLectivoId: periodos.anioLectivoId,
          numero: periodos.numero,
          nombre: periodos.nombre,
          fechaInicio: periodos.fechaInicio,
          fechaFin: periodos.fechaFin,
          fechaAperturaNotas: periodos.fechaAperturaNotas,
          fechaCierreNotas: periodos.fechaCierreNotas,
          estado: periodos.estado,
        })
        .from(periodos)
        .where(eq(periodos.anioLectivoId, anio.id))
        .orderBy(desc(periodos.numero));
      const activo = filas.find((fila) => fila.estado === 'ACTIVO');
      return ((activo ?? filas[0]) as PeriodoAcademico | undefined) ?? null;
    });
  }

  async metricas(
    ctx: TenantContext,
    esDocente: boolean,
    docenteId: string,
  ): Promise<MetricasPanel> {
    return this.withTenant(ctx, async (tx) => {
      const [est] = await tx
        .select({ valor: count() })
        .from(estudiantes)
        .where(
          and(eq(estudiantes.colegioId, ctx.colegioId), eq(estudiantes.estado, 'MATRICULADO')),
        );
      const [emp] = await tx
        .select({ valor: count() })
        .from(usuarios)
        .innerJoin(roles, eq(roles.id, usuarios.rolId))
        .where(
          and(
            eq(usuarios.colegioId, ctx.colegioId),
            eq(usuarios.activo, true),
            isNull(usuarios.deletedAt),
            eq(roles.tipoPersona, 'EMPLEADO'),
          ),
        );
      const [gru] = await tx
        .select({ valor: count() })
        .from(grupos)
        .where(eq(grupos.colegioId, ctx.colegioId));
      const [sed] = await tx
        .select({ valor: count() })
        .from(sedes)
        .where(and(eq(sedes.colegioId, ctx.colegioId), eq(sedes.activa, true)));
      const [car] = await tx
        .select({ valor: count() })
        .from(docentesAsignaturasGrupos)
        .where(
          esDocente
            ? and(
                eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId),
                eq(docentesAsignaturasGrupos.docenteId, docenteId),
              )
            : eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId),
        );
      const hoy = hoyLocal();
      const [asi] = await tx
        .select({ valor: count() })
        .from(asistenciasDiarias)
        .where(
          and(
            eq(asistenciasDiarias.colegioId, ctx.colegioId),
            eq(asistenciasDiarias.fecha, hoy),
            eq(asistenciasDiarias.estado, 'PRESENTE'),
          ),
        );
      const [cal] = await tx
        .select({ valor: count() })
        .from(calificaciones)
        .where(eq(calificaciones.colegioId, ctx.colegioId));
      const [eva] = await tx
        .select({ valor: count() })
        .from(evaluaciones)
        .where(
          esDocente
            ? and(eq(evaluaciones.colegioId, ctx.colegioId), eq(evaluaciones.docenteId, docenteId))
            : eq(evaluaciones.colegioId, ctx.colegioId),
        );
      return {
        estudiantes: Number(est?.valor ?? 0),
        empleados: Number(emp?.valor ?? 0),
        grupos: Number(gru?.valor ?? 0),
        sedes: Number(sed?.valor ?? 0),
        cargas: Number(car?.valor ?? 0),
        asistenciaHoy: Number(asi?.valor ?? 0),
        notasRegistradas: Number(cal?.valor ?? 0),
        evaluaciones: Number(eva?.valor ?? 0),
      };
    });
  }

  async estudiantesDeDocente(ctx: TenantContext, docenteId: string): Promise<number> {
    return this.withTenant(ctx, async (tx) => {
      const cargas = await tx
        .select({ grupoId: docentesAsignaturasGrupos.grupoId })
        .from(docentesAsignaturasGrupos)
        .where(
          and(
            eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId),
            eq(docentesAsignaturasGrupos.docenteId, docenteId),
          ),
        );
      const ids = [...new Set(cargas.map((carga) => carga.grupoId))];
      if (ids.length === 0) return 0;
      const [fila] = await tx
        .select({ valor: count() })
        .from(matriculas)
        .where(
          and(
            eq(matriculas.colegioId, ctx.colegioId),
            eq(matriculas.estado, 'MATRICULADO'),
            inArray(matriculas.grupoId, ids),
          ),
        );
      return Number(fila?.valor ?? 0);
    });
  }

  async pendientes(
    ctx: TenantContext,
    esDocente: boolean,
    docenteId: string,
    periodoId: string | null,
  ): Promise<{
    cargasSinPlanilla: number;
    gruposSinHorario: number;
    solicitudesRecuperacion: number;
  }> {
    return this.withTenant(ctx, async (tx) => {
      const [cargas] = await tx
        .select({ valor: count() })
        .from(docentesAsignaturasGrupos)
        .where(
          and(
            eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId),
            esDocente ? eq(docentesAsignaturasGrupos.docenteId, docenteId) : undefined,
            periodoId === null
              ? undefined
              : sql<boolean>`not exists (
                  select 1 from evaluaciones e
                  where e.colegio_id = ${docentesAsignaturasGrupos.colegioId}
                    and e.grupo_id = ${docentesAsignaturasGrupos.grupoId}
                    and e.asignatura_id = ${docentesAsignaturasGrupos.asignaturaId}
                    and e.periodo_id = ${periodoId}
                )`,
          ),
        );
      const [sinHorario] = await tx
        .select({ valor: count() })
        .from(grupos)
        .where(
          and(
            eq(grupos.colegioId, ctx.colegioId),
            sql<boolean>`not exists (
              select 1 from horarios h
              where h.colegio_id = ${grupos.colegioId}
                and h.grupo_id = ${grupos.id}
            )`,
          ),
        );
      const [recuperaciones] = await tx
        .select({ valor: count() })
        .from(solicitudesRecuperacion)
        .where(
          and(
            eq(solicitudesRecuperacion.colegioId, ctx.colegioId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
          ),
        );
      return {
        cargasSinPlanilla: Number(cargas?.valor ?? 0),
        gruposSinHorario: Number(sinHorario?.valor ?? 0),
        solicitudesRecuperacion: Number(recuperaciones?.valor ?? 0),
      };
    });
  }

  async auditoria(ctx: TenantContext, limite = 40): Promise<AuditoriaEntrada[]> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: auditLog.id,
          fecha: auditLog.createdAt,
          accion: auditLog.accion,
          entidad: auditLog.entidad,
          entidadId: auditLog.entidadId,
          usuario: sql<
            string | null
          >`coalesce(${auditLog.actorNombre}, nullif(trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos})), ''), ${auditLog.actorUsuario}, ${usuarios.usuario})`,
          motivo: sql<string | null>`${auditLog.metadata} ->> 'motivo'`,
          cambios: sql<Record<
            string,
            { antes: unknown; despues: unknown }
          > | null>`${auditLog.metadata} -> 'cambios'`,
        })
        .from(auditLog)
        .leftJoin(usuarios, eq(usuarios.id, auditLog.usuarioId))
        .where(eq(auditLog.colegioId, ctx.colegioId))
        .orderBy(desc(auditLog.createdAt))
        .limit(limite);
      return filas.map((fila) => ({
        ...fila,
        fecha: fila.fecha.toISOString(),
      }));
    });
  }
}
