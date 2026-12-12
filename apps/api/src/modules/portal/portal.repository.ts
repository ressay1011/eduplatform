/**
 * PortalRepository — lectura de los datos del estudiante vinculado a la
 * sesión (estudiante o acudiente). Nada de esto acepta un id sin comprobar
 * el vínculo.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  acudientesEstudiantes,
  aniosLectivos,
  areas,
  asistenciasDiarias,
  asignaturas,
  aulas,
  bloquesHorarios,
  certificados,
  estudiantes,
  grados,
  grupos,
  horarios,
  matriculas,
  notasPeriodo,
  periodos,
  plantillasCertificados,
  sedes,
  usuarios,
} from '@eduplatform/database';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
  AsistenciaPortal,
  CertificadoPortal,
  EstudiantePortal,
  NotaConsulta,
  PeriodoAcademico,
  ResumenPortal,
} from '@eduplatform/types';
import { BaseRepository } from '../../shared/base.repository';

@Injectable()
export class PortalRepository extends BaseRepository {
  async estudiantesDe(ctx: TenantContext, usuarioId: string): Promise<EstudiantePortal[]> {
    return this.withTenant(ctx, async (tx) => {
      const propio = await tx
        .select(this.camposEstudiante())
        .from(estudiantes)
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .leftJoin(
          matriculas,
          and(eq(matriculas.estudianteId, estudiantes.id), eq(matriculas.estado, 'MATRICULADO')),
        )
        .leftJoin(grupos, eq(grupos.id, matriculas.grupoId))
        .leftJoin(grados, eq(grados.id, grupos.gradoId))
        .leftJoin(sedes, eq(sedes.id, grupos.sedeId))
        .where(
          and(
            eq(estudiantes.colegioId, ctx.colegioId),
            eq(estudiantes.usuarioId, usuarioId),
            isNull(usuarios.deletedAt),
          ),
        )
        .limit(1);

      const acudidos = await tx
        .select(this.camposEstudiante())
        .from(acudientesEstudiantes)
        .innerJoin(estudiantes, eq(estudiantes.id, acudientesEstudiantes.estudianteId))
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .leftJoin(
          matriculas,
          and(eq(matriculas.estudianteId, estudiantes.id), eq(matriculas.estado, 'MATRICULADO')),
        )
        .leftJoin(grupos, eq(grupos.id, matriculas.grupoId))
        .leftJoin(grados, eq(grados.id, grupos.gradoId))
        .leftJoin(sedes, eq(sedes.id, grupos.sedeId))
        .where(
          and(
            eq(acudientesEstudiantes.colegioId, ctx.colegioId),
            eq(acudientesEstudiantes.acudienteId, usuarioId),
            isNull(usuarios.deletedAt),
          ),
        )
        .orderBy(asc(usuarios.apellidos), asc(usuarios.nombres));

      const mapa = new Map<string, EstudiantePortal>();
      for (const fila of [...propio, ...acudidos]) mapa.set(fila.id, fila);
      return [...mapa.values()];
    });
  }

  private camposEstudiante() {
    return {
      id: estudiantes.id,
      nombres: sql<string>`coalesce(${usuarios.nombres}, '')`,
      apellidos: sql<string>`coalesce(${usuarios.apellidos}, '')`,
      codigoMatricula: estudiantes.codigoMatricula,
      estado: estudiantes.estado,
      grupoId: grupos.id,
      grupoNombre: sql<
        string | null
      >`case when ${grupos.id} is null then null else ${grados.numero} || '° ' || ${grupos.letra} end`,
      sedeNombre: sedes.nombre,
      jornada: grupos.jornada,
    } as const;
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

  async notas(
    ctx: TenantContext,
    estudianteId: string,
    periodoId: string,
  ): Promise<NotaConsulta[]> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          estudianteId: notasPeriodo.estudianteId,
          nombres: sql<string>`coalesce(${usuarios.nombres}, '')`,
          apellidos: sql<string>`coalesce(${usuarios.apellidos}, '')`,
          areaId: notasPeriodo.areaId,
          areaNombre: areas.nombre,
          asignaturaId: notasPeriodo.asignaturaId,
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
            eq(notasPeriodo.estudianteId, estudianteId),
            eq(notasPeriodo.periodoId, periodoId),
          ),
        )
        .orderBy(asc(notasPeriodo.areaId));
      return filas.map((fila) => ({
        ...fila,
        areaNombre: fila.areaNombre,
        asignaturaNombre: fila.asignaturaNombre,
        notaFinal: fila.notaFinal === null ? null : Number(fila.notaFinal),
      })) as NotaConsulta[];
    });
  }

  async horario(ctx: TenantContext, grupoId: string | null): Promise<ResumenPortal['horario']> {
    if (grupoId === null) return [];
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: horarios.id,
          bloqueId: horarios.bloqueId,
          diaSemana: bloquesHorarios.diaSemana,
          numeroBloque: bloquesHorarios.numeroBloque,
          horaInicio: bloquesHorarios.horaInicio,
          horaFin: bloquesHorarios.horaFin,
          grupoId: horarios.grupoId,
          grupoNombre: sql<string>`${grados.numero} || '° ' || ${grupos.letra}`,
          asignaturaId: horarios.asignaturaId,
          asignaturaNombre: asignaturas.nombre,
          docenteId: horarios.docenteId,
          docenteNombre: sql<string>`trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos}))`,
          aulaId: horarios.aulaId,
          aulaNombre: aulas.nombre,
        })
        .from(horarios)
        .innerJoin(bloquesHorarios, eq(bloquesHorarios.id, horarios.bloqueId))
        .innerJoin(grupos, eq(grupos.id, horarios.grupoId))
        .innerJoin(grados, eq(grados.id, grupos.gradoId))
        .innerJoin(asignaturas, eq(asignaturas.id, horarios.asignaturaId))
        .leftJoin(aulas, eq(aulas.id, horarios.aulaId))
        .innerJoin(usuarios, eq(usuarios.id, horarios.docenteId))
        .where(and(eq(horarios.colegioId, ctx.colegioId), eq(horarios.grupoId, grupoId)))
        .orderBy(asc(bloquesHorarios.diaSemana), asc(bloquesHorarios.numeroBloque));
      return filas as ResumenPortal['horario'];
    });
  }

  async asistencia(ctx: TenantContext, estudianteId: string): Promise<AsistenciaPortal[]> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          fecha: asistenciasDiarias.fecha,
          estado: asistenciasDiarias.estado,
          observacion: sql<string | null>`null`,
        })
        .from(asistenciasDiarias)
        .where(
          and(
            eq(asistenciasDiarias.colegioId, ctx.colegioId),
            eq(asistenciasDiarias.estudianteId, estudianteId),
          ),
        )
        .orderBy(desc(asistenciasDiarias.fecha))
        .limit(30);
      return filas as unknown as AsistenciaPortal[];
    });
  }

  async certificados(ctx: TenantContext, estudianteId: string): Promise<CertificadoPortal[]> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: certificados.id,
          tipo: plantillasCertificados.tipo,
          nombre: plantillasCertificados.nombre,
          codigoVerificacion: certificados.codigoVerificacion,
          fechaGeneracion: certificados.fechaGeneracion,
          pdfUrl: certificados.pdfUrl,
        })
        .from(certificados)
        .innerJoin(plantillasCertificados, eq(plantillasCertificados.id, certificados.plantillaId))
        .where(
          and(
            eq(certificados.colegioId, ctx.colegioId),
            eq(certificados.estudianteId, estudianteId),
          ),
        )
        .orderBy(desc(certificados.fechaGeneracion))
        .limit(20);
      return filas.map((fila) => ({
        ...fila,
        fechaGeneracion: fila.fechaGeneracion.toISOString(),
      })) as CertificadoPortal[];
    });
  }

  async periodosDeEstudiante(
    ctx: TenantContext,
    estudianteId: string,
  ): Promise<PeriodoAcademico[]> {
    return this.withTenant(ctx, async (tx) => {
      const [matricula] = await tx
        .select({ anioLectivoId: matriculas.anioLectivoId })
        .from(matriculas)
        .where(
          and(
            eq(matriculas.colegioId, ctx.colegioId),
            eq(matriculas.estudianteId, estudianteId),
            eq(matriculas.estado, 'MATRICULADO'),
          ),
        )
        .limit(1);
      if (matricula === undefined) return [];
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
          and(
            eq(periodos.colegioId, ctx.colegioId),
            eq(periodos.anioLectivoId, matricula.anioLectivoId),
          ),
        )
        .orderBy(asc(periodos.numero));
      return filas as PeriodoAcademico[];
    });
  }

  async resumen(
    ctx: TenantContext,
    estudianteId: string,
    periodoId: string | null,
  ): Promise<ResumenPortal | null> {
    const estudiantes = await this.estudiantesDe(ctx, ctx.userId ?? '');
    const estudiante = estudiantes.find((fila) => fila.id === estudianteId);
    if (estudiante === undefined) return null;
    const periodo =
      periodoId === null ? await this.periodoActual(ctx) : await this.periodo(ctx, periodoId);
    const notas = periodo === null ? [] : await this.notas(ctx, estudianteId, periodo.id);
    const conNota = notas.filter((fila) => fila.notaFinal !== null);
    const promedio =
      conNota.length === 0
        ? null
        : Math.round(
            (conNota.reduce((suma, fila) => suma + (fila.notaFinal ?? 0), 0) / conNota.length) *
              100,
          ) / 100;
    return {
      estudiante,
      periodo,
      periodos: await this.periodosDeEstudiante(ctx, estudianteId),
      notas,
      promedio,
      nivel: notas.find((fila) => fila.nivelDesempeno !== null)?.nivelDesempeno ?? null,
      horario: await this.horario(ctx, estudiante.grupoId),
      asistencia: await this.asistencia(ctx, estudianteId),
      certificados: await this.certificados(ctx, estudianteId),
    };
  }

  async estudiantesNombre(ctx: TenantContext, ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: estudiantes.id,
          nombres: usuarios.nombres,
          apellidos: usuarios.apellidos,
        })
        .from(estudiantes)
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .where(and(eq(estudiantes.colegioId, ctx.colegioId), inArray(estudiantes.id, ids)));
      return new Map(filas.map((fila) => [fila.id, `${fila.nombres} ${fila.apellidos}`.trim()]));
    });
  }
}
