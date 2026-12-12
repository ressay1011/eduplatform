/**
 * CalificacionesRepository — cargas, planilla, evaluaciones y notas.
 * Las reglas de período y propiedad de la carga viven en el service.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  areas,
  asignaturas,
  calificaciones,
  configuracionColegio,
  docentesAsignaturasGrupos,
  estudiantes,
  evaluaciones,
  grados,
  grupos,
  matriculas,
  notasPeriodo,
  periodos,
  sedes,
  usuarios,
} from '@eduplatform/database';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
  CargaAcademica,
  ConsultaNotasQuery,
  CrearEvaluacionRequest,
  EvaluacionCalificacion,
  FilaPlanilla,
  NotaConsulta,
  PeriodoAcademico,
  PlanillaCalificacion,
  ActualizarEvaluacionRequest,
} from '@eduplatform/types';
import { BaseRepository } from '../../shared/base.repository';

interface FilaCierre {
  estudianteId: string;
  evaluacionId: string;
  nota: number | null;
  porcentaje: number;
  areaId: string;
  areaNombre: string;
  asignaturaId: string;
  asignaturaNombre: string;
}

@Injectable()
export class CalificacionesRepository extends BaseRepository {
  async cargas(ctx: TenantContext, usuarioId: string, todas: boolean): Promise<CargaAcademica[]> {
    return this.withTenant(ctx, async (tx) => {
      const condiciones = [eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId)];
      if (!todas) condiciones.push(eq(docentesAsignaturasGrupos.docenteId, usuarioId));
      const filas = await tx
        .select({
          id: docentesAsignaturasGrupos.id,
          anioLectivoId: docentesAsignaturasGrupos.anioLectivoId,
          docenteId: docentesAsignaturasGrupos.docenteId,
          docenteNombre: sql<string>`trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos}))`,
          asignaturaId: asignaturas.id,
          asignaturaNombre: asignaturas.nombre,
          areaId: areas.id,
          areaNombre: areas.nombre,
          grupoId: grupos.id,
          grupoNombre: sql<string>`${grados.numero} || '° ' || ${grupos.letra}`,
          sedeNombre: sedes.nombre,
          jornada: grupos.jornada,
        })
        .from(docentesAsignaturasGrupos)
        .innerJoin(usuarios, eq(usuarios.id, docentesAsignaturasGrupos.docenteId))
        .innerJoin(asignaturas, eq(asignaturas.id, docentesAsignaturasGrupos.asignaturaId))
        .innerJoin(areas, eq(areas.id, asignaturas.areaId))
        .innerJoin(grupos, eq(grupos.id, docentesAsignaturasGrupos.grupoId))
        .innerJoin(grados, eq(grados.id, grupos.gradoId))
        .innerJoin(sedes, eq(sedes.id, grupos.sedeId))
        .where(and(...condiciones))
        .orderBy(asc(grados.numero), asc(grupos.letra), asc(asignaturas.nombre));
      return filas as CargaAcademica[];
    });
  }

  async cargaPorId(ctx: TenantContext, cargaId: string): Promise<CargaAcademica | null> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: docentesAsignaturasGrupos.id,
          anioLectivoId: docentesAsignaturasGrupos.anioLectivoId,
          docenteId: docentesAsignaturasGrupos.docenteId,
          docenteNombre: sql<string>`trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos}))`,
          asignaturaId: asignaturas.id,
          asignaturaNombre: asignaturas.nombre,
          areaId: areas.id,
          areaNombre: areas.nombre,
          grupoId: grupos.id,
          grupoNombre: sql<string>`${grados.numero} || '° ' || ${grupos.letra}`,
          sedeNombre: sedes.nombre,
          jornada: grupos.jornada,
        })
        .from(docentesAsignaturasGrupos)
        .innerJoin(usuarios, eq(usuarios.id, docentesAsignaturasGrupos.docenteId))
        .innerJoin(asignaturas, eq(asignaturas.id, docentesAsignaturasGrupos.asignaturaId))
        .innerJoin(areas, eq(areas.id, asignaturas.areaId))
        .innerJoin(grupos, eq(grupos.id, docentesAsignaturasGrupos.grupoId))
        .innerJoin(grados, eq(grados.id, grupos.gradoId))
        .innerJoin(sedes, eq(sedes.id, grupos.sedeId))
        .where(
          and(
            eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId),
            eq(docentesAsignaturasGrupos.id, cargaId),
          ),
        )
        .limit(1);
      return (filas[0] as CargaAcademica | undefined) ?? null;
    });
  }

  async periodo(ctx: TenantContext, periodoId: string): Promise<PeriodoAcademico | null> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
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
        .where(and(eq(periodos.colegioId, ctx.colegioId), eq(periodos.id, periodoId)))
        .limit(1);
      return (fila as PeriodoAcademico | undefined) ?? null;
    });
  }

  async evaluaciones(
    ctx: TenantContext,
    cargaId: string,
    periodoId: string,
  ): Promise<EvaluacionCalificacion[]> {
    return this.withTenant(ctx, async (tx) => {
      const carga = await this.cargaPorId(ctx, cargaId);
      if (carga === null) return [];
      const filas = await tx
        .select({
          id: evaluaciones.id,
          nombre: evaluaciones.nombre,
          porcentaje: evaluaciones.porcentaje,
          fecha: evaluaciones.fecha,
          descripcion: evaluaciones.descripcion,
        })
        .from(evaluaciones)
        .where(
          and(
            eq(evaluaciones.colegioId, ctx.colegioId),
            eq(evaluaciones.periodoId, periodoId),
            eq(evaluaciones.asignaturaId, carga.asignaturaId),
            eq(evaluaciones.grupoId, carga.grupoId),
            eq(evaluaciones.docenteId, carga.docenteId),
          ),
        )
        .orderBy(asc(evaluaciones.nombre));
      return filas as EvaluacionCalificacion[];
    });
  }

  async planilla(
    ctx: TenantContext,
    cargaId: string,
    periodoId: string,
  ): Promise<PlanillaCalificacion | null> {
    return this.withTenant(ctx, async (tx) => {
      const carga = await this.cargaPorId(ctx, cargaId);
      const periodo = await this.periodo(ctx, periodoId);
      if (carga === null || periodo === null) return null;
      if (periodo.anioLectivoId !== carga.anioLectivoId) return null;

      const evs = await this.evaluaciones(ctx, cargaId, periodoId);
      const estudiantesFilas = await tx
        .select({
          estudianteId: estudiantes.id,
          nombres: sql<string>`coalesce(${usuarios.nombres}, '')`,
          apellidos: sql<string>`coalesce(${usuarios.apellidos}, '')`,
          numeroDocumento: sql<string>`coalesce(${usuarios.numeroDocumento}, '')`,
        })
        .from(matriculas)
        .innerJoin(estudiantes, eq(estudiantes.id, matriculas.estudianteId))
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .where(
          and(
            eq(matriculas.colegioId, ctx.colegioId),
            eq(matriculas.grupoId, carga.grupoId),
            eq(matriculas.estado, 'MATRICULADO'),
            isNull(usuarios.deletedAt),
          ),
        )
        .orderBy(asc(usuarios.apellidos), asc(usuarios.nombres));

      const evalIds = evs.map((ev) => ev.id);
      const studentIds = estudiantesFilas.map((e) => e.estudianteId);
      const notasFilas =
        evalIds.length === 0 || studentIds.length === 0
          ? []
          : await tx
              .select({
                evaluacionId: calificaciones.evaluacionId,
                estudianteId: calificaciones.estudianteId,
                nota: calificaciones.nota,
              })
              .from(calificaciones)
              .where(
                and(
                  eq(calificaciones.colegioId, ctx.colegioId),
                  inArray(calificaciones.evaluacionId, evalIds),
                  inArray(calificaciones.estudianteId, studentIds),
                ),
              );
      const mapa = new Map<string, number | null>();
      for (const fila of notasFilas) {
        mapa.set(
          `${fila.evaluacionId}:${fila.estudianteId}`,
          fila.nota === null ? null : Number(fila.nota),
        );
      }
      const estudiantesPlanilla: FilaPlanilla[] = estudiantesFilas.map((est) => {
        const notas: Record<string, number | null> = {};
        for (const ev of evs) notas[ev.id] = mapa.get(`${ev.id}:${est.estudianteId}`) ?? null;
        return { ...est, notas };
      });
      return { carga, periodo, evaluaciones: evs, estudiantes: estudiantesPlanilla };
    });
  }

  async crearEvaluacion(
    ctx: TenantContext,
    carga: CargaAcademica,
    datos: CrearEvaluacionRequest,
  ): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(evaluaciones)
        .values({
          colegioId: ctx.colegioId,
          periodoId: datos.periodoId,
          asignaturaId: carga.asignaturaId,
          grupoId: carga.grupoId,
          docenteId: carga.docenteId,
          nombre: datos.nombre,
          porcentaje: datos.porcentaje,
          fecha: datos.fecha ?? null,
          descripcion: datos.descripcion ?? null,
        })
        .returning({ id: evaluaciones.id });
      if (fila === undefined) throw new Error('No se pudo crear la evaluación');
      return fila;
    });
  }

  async actualizarEvaluacion(
    ctx: TenantContext,
    id: string,
    datos: ActualizarEvaluacionRequest,
  ): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .update(evaluaciones)
        .set({
          ...(datos.nombre !== undefined ? { nombre: datos.nombre } : {}),
          ...(datos.porcentaje !== undefined ? { porcentaje: datos.porcentaje } : {}),
          ...(datos.fecha !== undefined ? { fecha: datos.fecha } : {}),
          ...(datos.descripcion !== undefined ? { descripcion: datos.descripcion } : {}),
        })
        .where(and(eq(evaluaciones.colegioId, ctx.colegioId), eq(evaluaciones.id, id)))
        .returning({ id: evaluaciones.id });
      return filas.length > 0;
    });
  }

  async eliminarEvaluacion(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(evaluaciones)
        .where(and(eq(evaluaciones.colegioId, ctx.colegioId), eq(evaluaciones.id, id)))
        .returning({ id: evaluaciones.id });
      return filas.length > 0;
    });
  }

  async evaluacionPorId(
    ctx: TenantContext,
    evaluacionId: string,
  ): Promise<{
    id: string;
    periodoId: string;
    grupoId: string;
    asignaturaId: string;
    docenteId: string;
    porcentaje: number;
  } | null> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({
          id: evaluaciones.id,
          periodoId: evaluaciones.periodoId,
          grupoId: evaluaciones.grupoId,
          asignaturaId: evaluaciones.asignaturaId,
          docenteId: evaluaciones.docenteId,
          porcentaje: evaluaciones.porcentaje,
        })
        .from(evaluaciones)
        .where(and(eq(evaluaciones.colegioId, ctx.colegioId), eq(evaluaciones.id, evaluacionId)))
        .limit(1);
      return fila ?? null;
    });
  }

  async evaluacionPertenece(
    ctx: TenantContext,
    evaluacionId: string,
    carga: CargaAcademica,
    periodoId: string,
  ): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: evaluaciones.id })
        .from(evaluaciones)
        .where(
          and(
            eq(evaluaciones.colegioId, ctx.colegioId),
            eq(evaluaciones.id, evaluacionId),
            eq(evaluaciones.periodoId, periodoId),
            eq(evaluaciones.grupoId, carga.grupoId),
            eq(evaluaciones.asignaturaId, carga.asignaturaId),
          ),
        )
        .limit(1);
      return fila !== undefined;
    });
  }

  async estudianteEnGrupo(
    ctx: TenantContext,
    estudianteId: string,
    grupoId: string,
  ): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: matriculas.id })
        .from(matriculas)
        .where(
          and(
            eq(matriculas.colegioId, ctx.colegioId),
            eq(matriculas.estudianteId, estudianteId),
            eq(matriculas.grupoId, grupoId),
            eq(matriculas.estado, 'MATRICULADO'),
          ),
        )
        .limit(1);
      return fila !== undefined;
    });
  }

  async guardarNotas(
    ctx: TenantContext,
    evaluacionId: string,
    estudianteId: string,
    nota: number | null,
    usuarioId: string,
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .insert(calificaciones)
        .values({
          colegioId: ctx.colegioId,
          evaluacionId,
          estudianteId,
          nota: nota === null ? null : String(nota),
          registradaPorId: usuarioId,
        })
        .onConflictDoUpdate({
          target: [calificaciones.evaluacionId, calificaciones.estudianteId],
          set: {
            nota: nota === null ? null : String(nota),
            registradaPorId: usuarioId,
            updatedAt: new Date(),
          },
        });
    });
  }

  async datosCierre(
    ctx: TenantContext,
    carga: CargaAcademica,
    periodoId: string,
  ): Promise<{
    filas: FilaCierre[];
    estudiantes: { id: string; nombres: string; apellidos: string }[];
    config: { valoracionPor: 'AREA' | 'ASIGNATURA'; niveles: unknown };
  }> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          estudianteId: calificaciones.estudianteId,
          evaluacionId: evaluaciones.id,
          nota: calificaciones.nota,
          porcentaje: evaluaciones.porcentaje,
          areaId: areas.id,
          areaNombre: areas.nombre,
          asignaturaId: asignaturas.id,
          asignaturaNombre: asignaturas.nombre,
        })
        .from(evaluaciones)
        .innerJoin(calificaciones, eq(calificaciones.evaluacionId, evaluaciones.id))
        .innerJoin(asignaturas, eq(asignaturas.id, evaluaciones.asignaturaId))
        .innerJoin(areas, eq(areas.id, asignaturas.areaId))
        .where(
          and(
            eq(evaluaciones.colegioId, ctx.colegioId),
            eq(evaluaciones.periodoId, periodoId),
            eq(evaluaciones.grupoId, carga.grupoId),
            eq(evaluaciones.asignaturaId, carga.asignaturaId),
          ),
        );
      const estudiantesFilas = await tx
        .select({
          id: estudiantes.id,
          nombres: sql<string>`coalesce(${usuarios.nombres}, '')`,
          apellidos: sql<string>`coalesce(${usuarios.apellidos}, '')`,
        })
        .from(matriculas)
        .innerJoin(estudiantes, eq(estudiantes.id, matriculas.estudianteId))
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .where(
          and(
            eq(matriculas.colegioId, ctx.colegioId),
            eq(matriculas.grupoId, carga.grupoId),
            eq(matriculas.estado, 'MATRICULADO'),
          ),
        )
        .orderBy(asc(usuarios.apellidos), asc(usuarios.nombres));
      const [config] = await tx
        .select({
          valoracionPor: configuracionColegio.valoracionPor,
          niveles: configuracionColegio.nivelesDesempeno,
        })
        .from(configuracionColegio)
        .where(eq(configuracionColegio.colegioId, ctx.colegioId))
        .limit(1);
      return {
        filas: filas.map((f) => ({
          ...f,
          nota: f.nota === null ? null : Number(f.nota),
        })) as FilaCierre[],
        estudiantes: estudiantesFilas,
        config: {
          valoracionPor: (config?.valoracionPor ?? 'AREA') as 'AREA' | 'ASIGNATURA',
          niveles: config?.niveles ?? null,
        },
      };
    });
  }

  async guardarNotaPeriodo(
    ctx: TenantContext,
    datos: {
      periodoId: string;
      estudianteId: string;
      grupoId: string;
      areaId: string;
      asignaturaId: string | null;
      notaFinal: number | null;
      nivelDesempeno: string | null;
      usuarioId: string;
      tipoCierre: 'AUTOMATICO' | 'MANUAL_ANTICIPADO' | 'MANUAL_REAPERTURA';
    },
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      if (datos.asignaturaId === null) {
        // El unique con `asignatura_id NULL` no sirve como target de upsert:
        // PostgreSQL trata cada NULL como distinto. Se reemplaza la fila del área.
        await tx
          .delete(notasPeriodo)
          .where(
            and(
              eq(notasPeriodo.colegioId, ctx.colegioId),
              eq(notasPeriodo.periodoId, datos.periodoId),
              eq(notasPeriodo.estudianteId, datos.estudianteId),
              eq(notasPeriodo.areaId, datos.areaId),
              isNull(notasPeriodo.asignaturaId),
            ),
          );
        await tx.insert(notasPeriodo).values({
          colegioId: ctx.colegioId,
          periodoId: datos.periodoId,
          estudianteId: datos.estudianteId,
          grupoId: datos.grupoId,
          areaId: datos.areaId,
          asignaturaId: null,
          notaFinal: datos.notaFinal === null ? null : String(datos.notaFinal),
          nivelDesempeno: datos.nivelDesempeno as never,
          cerradaEn: new Date(),
          cerradaPorId: datos.usuarioId,
          tipoCierre: datos.tipoCierre,
        });
        return;
      }
      await tx
        .insert(notasPeriodo)
        .values({
          colegioId: ctx.colegioId,
          periodoId: datos.periodoId,
          estudianteId: datos.estudianteId,
          grupoId: datos.grupoId,
          areaId: datos.areaId,
          asignaturaId: datos.asignaturaId,
          notaFinal: datos.notaFinal === null ? null : String(datos.notaFinal),
          nivelDesempeno: datos.nivelDesempeno as never,
          cerradaEn: new Date(),
          cerradaPorId: datos.usuarioId,
          tipoCierre: datos.tipoCierre,
        })
        .onConflictDoUpdate({
          target: [
            notasPeriodo.periodoId,
            notasPeriodo.estudianteId,
            notasPeriodo.areaId,
            notasPeriodo.asignaturaId,
          ],
          set: {
            notaFinal: datos.notaFinal === null ? null : String(datos.notaFinal),
            nivelDesempeno: datos.nivelDesempeno as never,
            cerradaEn: new Date(),
            cerradaPorId: datos.usuarioId,
            tipoCierre: datos.tipoCierre,
            updatedAt: new Date(),
          },
        });
    });
  }

  async sumaPorcentajes(
    ctx: TenantContext,
    carga: CargaAcademica,
    periodoId: string,
  ): Promise<number> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ total: sql<string>`coalesce(sum(${evaluaciones.porcentaje}), 0)` })
        .from(evaluaciones)
        .where(
          and(
            eq(evaluaciones.colegioId, ctx.colegioId),
            eq(evaluaciones.periodoId, periodoId),
            eq(evaluaciones.grupoId, carga.grupoId),
            eq(evaluaciones.asignaturaId, carga.asignaturaId),
          ),
        );
      return Number(fila?.total ?? 0);
    });
  }

  async reabrirPeriodo(ctx: TenantContext, periodoId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(periodos)
        .set({ estado: 'ACTIVO', cerradoEn: null, tipoCierre: null, updatedAt: new Date() })
        .where(and(eq(periodos.colegioId, ctx.colegioId), eq(periodos.id, periodoId)));
    });
  }

  async cerrarPeriodo(ctx: TenantContext, periodoId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(periodos)
        .set({ estado: 'CERRADO', cerradoEn: new Date() })
        .where(and(eq(periodos.colegioId, ctx.colegioId), eq(periodos.id, periodoId)));
    });
  }

  async consulta(ctx: TenantContext, filtros: ConsultaNotasQuery): Promise<NotaConsulta[]> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          estudianteId: notasPeriodo.estudianteId,
          nombres: sql<string>`coalesce(${usuarios.nombres}, '')`,
          apellidos: sql<string>`coalesce(${usuarios.apellidos}, '')`,
          areaId: areas.id,
          areaNombre: areas.nombre,
          asignaturaId: asignaturas.id,
          asignaturaNombre: asignaturas.nombre,
          notaFinal: notasPeriodo.notaFinal,
          nivelDesempeno: notasPeriodo.nivelDesempeno,
          fallas: notasPeriodo.fallas,
        })
        .from(notasPeriodo)
        .innerJoin(estudiantes, eq(estudiantes.id, notasPeriodo.estudianteId))
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .innerJoin(areas, eq(areas.id, notasPeriodo.areaId))
        .leftJoin(asignaturas, eq(asignaturas.id, notasPeriodo.asignaturaId))
        .where(
          and(
            eq(notasPeriodo.colegioId, ctx.colegioId),
            eq(notasPeriodo.periodoId, filtros.periodoId),
            eq(notasPeriodo.grupoId, filtros.grupoId),
          ),
        )
        .orderBy(asc(usuarios.apellidos), asc(usuarios.nombres), asc(areas.nombre));
      return filas.map((f) => ({
        ...f,
        notaFinal: f.notaFinal === null ? null : Number(f.notaFinal),
      })) as NotaConsulta[];
    });
  }

  /** Períodos del año de una carga, para el selector de la planilla. */
  async periodosDeCarga(ctx: TenantContext, anioLectivoId: string): Promise<PeriodoAcademico[]> {
    return this.withTenant(ctx, async (tx) => {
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
        .where(
          and(eq(periodos.colegioId, ctx.colegioId), eq(periodos.anioLectivoId, anioLectivoId)),
        )
        .orderBy(desc(periodos.numero));
      return filas as PeriodoAcademico[];
    });
  }
}
