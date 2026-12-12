/**
 * AcadémicoRepository — estructura del año y catálogos del colegio.
 * Toda consulta pasa por `withTenant`; el `colegioId` se filtra además de la RLS.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  aniosLectivos,
  areas,
  asignaturas,
  aulas,
  bloquesHorarios,
  docentesAsignaturasGrupos,
  grados,
  grupos,
  periodos,
  roles,
  sedes,
  usuarios,
} from '@eduplatform/database';
import { and, asc, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type {
  AnioAcademico,
  AulaAcademica,
  BloqueAcademico,
  CargaAcademica,
  CrearAnioRequest,
  CrearAreaRequest,
  CrearAsignaturaRequest,
  CrearAulaRequest,
  CrearBloqueRequest,
  CrearCargaRequest,
  CrearGrupoRequest,
  CrearPeriodoRequest,
  ActualizarPeriodoRequest,
  DocenteAcademico,
  GradoAcademico,
  GrupoAcademico,
  PanoramaAcademico,
  PeriodoAcademico,
  SedeAcademica,
} from '@eduplatform/types';
import { BaseRepository } from '../../shared/base.repository';

@Injectable()
export class AcademicoRepository extends BaseRepository {
  async panorama(ctx: TenantContext): Promise<PanoramaAcademico> {
    return this.withTenant(ctx, async (tx) => {
      const anios = await tx
        .select({
          id: aniosLectivos.id,
          anio: aniosLectivos.anio,
          fechaInicio: aniosLectivos.fechaInicio,
          fechaFin: aniosLectivos.fechaFin,
          estado: aniosLectivos.estado,
        })
        .from(aniosLectivos)
        .where(eq(aniosLectivos.colegioId, ctx.colegioId))
        .orderBy(desc(aniosLectivos.anio));
      const anio = anios.find((fila) => fila.estado === 'ACTIVO') ?? anios[0] ?? null;

      const periodosFilas =
        anio === null
          ? []
          : await tx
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
              .orderBy(asc(periodos.numero));

      const sedesFilas = await tx
        .select({ id: sedes.id, nombre: sedes.nombre, jornadas: sedes.jornadas })
        .from(sedes)
        .where(and(eq(sedes.colegioId, ctx.colegioId), eq(sedes.activa, true)))
        .orderBy(asc(sedes.nombre));

      const gradosFilas = await tx
        .select({
          id: grados.id,
          nivel: grados.nivel,
          numero: grados.numero,
          nombre: grados.nombre,
          activo: grados.activo,
        })
        .from(grados)
        .where(eq(grados.colegioId, ctx.colegioId))
        .orderBy(asc(grados.numero));

      const gruposFilas =
        anio === null
          ? []
          : await tx
              .select({
                id: grupos.id,
                gradoId: grupos.gradoId,
                gradoNumero: grados.numero,
                gradoNombre: grados.nombre,
                letra: grupos.letra,
                jornada: grupos.jornada,
                sedeId: grupos.sedeId,
                sedeNombre: sedes.nombre,
                anioLectivoId: grupos.anioLectivoId,
                directorGrupoId: grupos.directorGrupoId,
                directorNombre: sql<
                  string | null
                >`nullif(trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos})), '')`,
                cupoMaximo: grupos.cupoMaximo,
              })
              .from(grupos)
              .innerJoin(grados, eq(grados.id, grupos.gradoId))
              .innerJoin(sedes, eq(sedes.id, grupos.sedeId))
              .leftJoin(usuarios, eq(usuarios.id, grupos.directorGrupoId))
              .where(eq(grupos.anioLectivoId, anio.id))
              .orderBy(asc(grados.numero), asc(grupos.letra));

      const areasFilas = await tx
        .select({ id: areas.id, nombre: areas.nombre, obligatoria: areas.obligatoria })
        .from(areas)
        .where(eq(areas.colegioId, ctx.colegioId))
        .orderBy(asc(areas.nombre));

      const asignaturasFilas = await tx
        .select({
          id: asignaturas.id,
          areaId: asignaturas.areaId,
          areaNombre: areas.nombre,
          gradoId: asignaturas.gradoId,
          gradoNombre: grados.nombre,
          nombre: asignaturas.nombre,
          intensidadHoraria: asignaturas.intensidadHoraria,
        })
        .from(asignaturas)
        .innerJoin(areas, eq(areas.id, asignaturas.areaId))
        .leftJoin(grados, eq(grados.id, asignaturas.gradoId))
        .where(eq(asignaturas.colegioId, ctx.colegioId))
        .orderBy(asc(areas.nombre), asc(asignaturas.nombre));

      const docentesFilas = await tx
        .select({
          id: usuarios.id,
          usuario: usuarios.usuario,
          nombre: sql<string>`coalesce(nullif(trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos})), ''), ${usuarios.usuario})`,
          rolNombre: roles.nombre,
        })
        .from(usuarios)
        .leftJoin(roles, eq(roles.id, usuarios.rolId))
        .where(
          and(
            eq(usuarios.colegioId, ctx.colegioId),
            eq(usuarios.activo, true),
            isNull(usuarios.deletedAt),
            or(eq(roles.nombre, 'Docente'), eq(usuarios.esAdmin, true)),
          ),
        )
        .orderBy(asc(usuarios.apellidos), asc(usuarios.nombres));

      const cargasFilas =
        anio === null
          ? []
          : await tx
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
              .where(eq(docentesAsignaturasGrupos.anioLectivoId, anio.id))
              .orderBy(asc(grados.numero), asc(grupos.letra), asc(asignaturas.nombre));

      const aulasFilas = await tx
        .select({
          id: aulas.id,
          nombre: aulas.nombre,
          capacidad: aulas.capacidad,
          activa: aulas.activa,
        })
        .from(aulas)
        .where(eq(aulas.colegioId, ctx.colegioId))
        .orderBy(asc(aulas.nombre));

      const bloquesFilas =
        anio === null
          ? []
          : await tx
              .select({
                id: bloquesHorarios.id,
                anioLectivoId: bloquesHorarios.anioLectivoId,
                jornada: bloquesHorarios.jornada,
                diaSemana: bloquesHorarios.diaSemana,
                numeroBloque: bloquesHorarios.numeroBloque,
                horaInicio: bloquesHorarios.horaInicio,
                horaFin: bloquesHorarios.horaFin,
                tipo: bloquesHorarios.tipo,
              })
              .from(bloquesHorarios)
              .where(eq(bloquesHorarios.anioLectivoId, anio.id))
              .orderBy(asc(bloquesHorarios.jornada), asc(bloquesHorarios.numeroBloque));

      return {
        anio: anio as AnioAcademico | null,
        periodos: periodosFilas as PeriodoAcademico[],
        sedes: sedesFilas as SedeAcademica[],
        grados: gradosFilas as GradoAcademico[],
        grupos: gruposFilas.map((fila) => ({
          ...fila,
          nombre: `${fila.gradoNumero}° ${fila.letra}`,
        })) as GrupoAcademico[],
        areas: areasFilas,
        asignaturas: asignaturasFilas,
        docentes: docentesFilas as DocenteAcademico[],
        cargas: cargasFilas as CargaAcademica[],
        aulas: aulasFilas as AulaAcademica[],
        bloques: bloquesFilas as BloqueAcademico[],
      };
    });
  }

  async anioActivo(ctx: TenantContext): Promise<AnioAcademico | null> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: aniosLectivos.id,
          anio: aniosLectivos.anio,
          fechaInicio: aniosLectivos.fechaInicio,
          fechaFin: aniosLectivos.fechaFin,
          estado: aniosLectivos.estado,
        })
        .from(aniosLectivos)
        .where(and(eq(aniosLectivos.colegioId, ctx.colegioId), eq(aniosLectivos.estado, 'ACTIVO')))
        .limit(1);
      return (filas[0] as AnioAcademico | undefined) ?? null;
    });
  }

  async crearAnio(ctx: TenantContext, datos: CrearAnioRequest): Promise<AnioAcademico> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(aniosLectivos)
        .values({
          colegioId: ctx.colegioId,
          anio: datos.anio,
          fechaInicio: datos.fechaInicio,
          fechaFin: datos.fechaFin,
        })
        .returning({
          id: aniosLectivos.id,
          anio: aniosLectivos.anio,
          fechaInicio: aniosLectivos.fechaInicio,
          fechaFin: aniosLectivos.fechaFin,
          estado: aniosLectivos.estado,
        });
      if (fila === undefined) throw new Error('No se pudo crear el año lectivo');
      return fila as AnioAcademico;
    });
  }

  async crearPeriodo(
    ctx: TenantContext,
    anioId: string,
    datos: CrearPeriodoRequest,
  ): Promise<PeriodoAcademico> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(periodos)
        .values({
          colegioId: ctx.colegioId,
          anioLectivoId: anioId,
          numero: datos.numero,
          nombre: datos.nombre,
          fechaInicio: datos.fechaInicio,
          fechaFin: datos.fechaFin,
          fechaAperturaNotas: datos.fechaAperturaNotas,
          fechaCierreNotas: datos.fechaCierreNotas,
        })
        .returning({
          id: periodos.id,
          anioLectivoId: periodos.anioLectivoId,
          numero: periodos.numero,
          nombre: periodos.nombre,
          fechaInicio: periodos.fechaInicio,
          fechaFin: periodos.fechaFin,
          fechaAperturaNotas: periodos.fechaAperturaNotas,
          fechaCierreNotas: periodos.fechaCierreNotas,
          estado: periodos.estado,
        });
      if (fila === undefined) throw new Error('No se pudo crear el período');
      return fila as PeriodoAcademico;
    });
  }

  async activarAnio(ctx: TenantContext, anioId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(aniosLectivos)
        .set({ estado: 'CONFIGURACION' })
        .where(and(eq(aniosLectivos.colegioId, ctx.colegioId), eq(aniosLectivos.estado, 'ACTIVO')));
      await tx
        .update(aniosLectivos)
        .set({ estado: 'ACTIVO' })
        .where(and(eq(aniosLectivos.colegioId, ctx.colegioId), eq(aniosLectivos.id, anioId)));
    });
  }

  async anioPorId(ctx: TenantContext, anioId: string): Promise<AnioAcademico | null> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({
          id: aniosLectivos.id,
          anio: aniosLectivos.anio,
          fechaInicio: aniosLectivos.fechaInicio,
          fechaFin: aniosLectivos.fechaFin,
          estado: aniosLectivos.estado,
        })
        .from(aniosLectivos)
        .where(and(eq(aniosLectivos.colegioId, ctx.colegioId), eq(aniosLectivos.id, anioId)))
        .limit(1);
      return (fila as AnioAcademico | undefined) ?? null;
    });
  }

  async actualizarPeriodo(
    ctx: TenantContext,
    periodoId: string,
    datos: ActualizarPeriodoRequest,
  ): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [actual] = await tx
        .select({ anioLectivoId: periodos.anioLectivoId })
        .from(periodos)
        .where(and(eq(periodos.colegioId, ctx.colegioId), eq(periodos.id, periodoId)))
        .limit(1);
      if (actual === undefined) return false;
      if (datos.estado === 'ACTIVO') {
        await tx
          .update(periodos)
          .set({ estado: 'PENDIENTE' })
          .where(
            and(
              eq(periodos.colegioId, ctx.colegioId),
              eq(periodos.anioLectivoId, actual.anioLectivoId),
              eq(periodos.estado, 'ACTIVO'),
            ),
          );
      }
      const filas = await tx
        .update(periodos)
        .set({
          ...(datos.nombre !== undefined ? { nombre: datos.nombre } : {}),
          ...(datos.fechaInicio !== undefined ? { fechaInicio: datos.fechaInicio } : {}),
          ...(datos.fechaFin !== undefined ? { fechaFin: datos.fechaFin } : {}),
          ...(datos.fechaAperturaNotas !== undefined
            ? { fechaAperturaNotas: datos.fechaAperturaNotas }
            : {}),
          ...(datos.fechaCierreNotas !== undefined
            ? { fechaCierreNotas: datos.fechaCierreNotas }
            : {}),
          ...(datos.estado !== undefined ? { estado: datos.estado } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(periodos.colegioId, ctx.colegioId), eq(periodos.id, periodoId)))
        .returning({ id: periodos.id });
      return filas.length > 0;
    });
  }

  async eliminarGrupo(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(grupos)
        .where(and(eq(grupos.colegioId, ctx.colegioId), eq(grupos.id, id)))
        .returning({ id: grupos.id });
      return filas.length > 0;
    });
  }

  async eliminarCarga(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(docentesAsignaturasGrupos)
        .where(
          and(
            eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId),
            eq(docentesAsignaturasGrupos.id, id),
          ),
        )
        .returning({ id: docentesAsignaturasGrupos.id });
      return filas.length > 0;
    });
  }

  async eliminarArea(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(areas)
        .where(and(eq(areas.colegioId, ctx.colegioId), eq(areas.id, id)))
        .returning({ id: areas.id });
      return filas.length > 0;
    });
  }

  async eliminarAsignatura(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(asignaturas)
        .where(and(eq(asignaturas.colegioId, ctx.colegioId), eq(asignaturas.id, id)))
        .returning({ id: asignaturas.id });
      return filas.length > 0;
    });
  }

  async eliminarAula(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(aulas)
        .where(and(eq(aulas.colegioId, ctx.colegioId), eq(aulas.id, id)))
        .returning({ id: aulas.id });
      return filas.length > 0;
    });
  }

  async eliminarBloque(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(bloquesHorarios)
        .where(and(eq(bloquesHorarios.colegioId, ctx.colegioId), eq(bloquesHorarios.id, id)))
        .returning({ id: bloquesHorarios.id });
      return filas.length > 0;
    });
  }

  async crearArea(ctx: TenantContext, datos: CrearAreaRequest): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(areas)
        .values({ colegioId: ctx.colegioId, nombre: datos.nombre, obligatoria: datos.obligatoria })
        .returning({ id: areas.id });
      if (fila === undefined) throw new Error('No se pudo crear el área');
      return fila;
    });
  }

  async crearAsignatura(
    ctx: TenantContext,
    datos: CrearAsignaturaRequest,
  ): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(asignaturas)
        .values({
          colegioId: ctx.colegioId,
          areaId: datos.areaId,
          gradoId: datos.gradoId ?? null,
          nombre: datos.nombre,
          intensidadHoraria: datos.intensidadHoraria,
        })
        .returning({ id: asignaturas.id });
      if (fila === undefined) throw new Error('No se pudo crear la asignatura');
      return fila;
    });
  }

  async crearGrupo(
    ctx: TenantContext,
    anioId: string,
    datos: CrearGrupoRequest,
  ): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(grupos)
        .values({
          colegioId: ctx.colegioId,
          sedeId: datos.sedeId,
          anioLectivoId: anioId,
          gradoId: datos.gradoId,
          directorGrupoId: datos.directorGrupoId ?? null,
          letra: datos.letra,
          jornada: datos.jornada,
          cupoMaximo: datos.cupoMaximo ?? null,
        })
        .returning({ id: grupos.id });
      if (fila === undefined) throw new Error('No se pudo crear el grupo');
      return fila;
    });
  }

  async crearCarga(
    ctx: TenantContext,
    anioId: string,
    datos: CrearCargaRequest,
  ): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(docentesAsignaturasGrupos)
        .values({
          colegioId: ctx.colegioId,
          anioLectivoId: anioId,
          docenteId: datos.docenteId,
          asignaturaId: datos.asignaturaId,
          grupoId: datos.grupoId,
        })
        .returning({ id: docentesAsignaturasGrupos.id });
      if (fila === undefined) throw new Error('No se pudo crear la carga académica');
      return fila;
    });
  }

  async crearAula(ctx: TenantContext, datos: CrearAulaRequest): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(aulas)
        .values({
          colegioId: ctx.colegioId,
          nombre: datos.nombre,
          capacidad: datos.capacidad ?? null,
          activa: datos.activa,
        })
        .returning({ id: aulas.id });
      if (fila === undefined) throw new Error('No se pudo crear el aula');
      return fila;
    });
  }

  async crearBloque(
    ctx: TenantContext,
    anioId: string,
    datos: CrearBloqueRequest,
  ): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(bloquesHorarios)
        .values({
          colegioId: ctx.colegioId,
          anioLectivoId: anioId,
          jornada: datos.jornada,
          diaSemana: datos.diaSemana,
          numeroBloque: datos.numeroBloque,
          horaInicio: datos.horaInicio,
          horaFin: datos.horaFin,
          tipo: datos.tipo,
        })
        .returning({ id: bloquesHorarios.id });
      if (fila === undefined) throw new Error('No se pudo crear el bloque');
      return fila;
    });
  }

  /** Grupos, cargas y materias para validar pertenencia al colegio. */
  async grupoExiste(ctx: TenantContext, grupoId: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: grupos.id })
        .from(grupos)
        .where(and(eq(grupos.colegioId, ctx.colegioId), eq(grupos.id, grupoId)))
        .limit(1);
      return fila !== undefined;
    });
  }

  async asignaturaExiste(ctx: TenantContext, asignaturaId: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: asignaturas.id })
        .from(asignaturas)
        .where(and(eq(asignaturas.colegioId, ctx.colegioId), eq(asignaturas.id, asignaturaId)))
        .limit(1);
      return fila !== undefined;
    });
  }
}
