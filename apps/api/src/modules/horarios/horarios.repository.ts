/**
 * HorariosRepository — asignación de una carga a un bloque del año.
 * Los choques se comprueban en el service con consultas; la BD además tiene
 * únicos por (bloque, grupo) y (bloque, docente).
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  asignaturas,
  aulas,
  bloquesHorarios,
  grados,
  grupos,
  horarios,
  usuarios,
} from '@eduplatform/database';
import { and, asc, eq, sql } from 'drizzle-orm';
import type {
  CrearHorarioRequest,
  HorarioAcademico,
  ListarHorariosQuery,
} from '@eduplatform/types';
import { BaseRepository } from '../../shared/base.repository';

@Injectable()
export class HorariosRepository extends BaseRepository {
  async listar(ctx: TenantContext, filtros: ListarHorariosQuery): Promise<HorarioAcademico[]> {
    return this.withTenant(ctx, async (tx) => {
      const condiciones = [eq(horarios.colegioId, ctx.colegioId)];
      if (filtros.grupoId !== undefined) condiciones.push(eq(horarios.grupoId, filtros.grupoId));
      if (filtros.docenteId !== undefined) {
        condiciones.push(eq(horarios.docenteId, filtros.docenteId));
      }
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
        .innerJoin(usuarios, eq(usuarios.id, horarios.docenteId))
        .leftJoin(aulas, eq(aulas.id, horarios.aulaId))
        .where(and(...condiciones))
        .orderBy(asc(bloquesHorarios.diaSemana), asc(bloquesHorarios.numeroBloque));
      return filas as HorarioAcademico[];
    });
  }

  async crear(ctx: TenantContext, datos: CrearHorarioRequest): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(horarios)
        .values({
          colegioId: ctx.colegioId,
          bloqueId: datos.bloqueId,
          grupoId: datos.grupoId,
          asignaturaId: datos.asignaturaId,
          docenteId: datos.docenteId,
          aulaId: datos.aulaId ?? null,
        })
        .returning({ id: horarios.id });
      if (fila === undefined) throw new Error('No se pudo crear el horario');
      return fila;
    });
  }

  async eliminar(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .delete(horarios)
        .where(and(eq(horarios.colegioId, ctx.colegioId), eq(horarios.id, id)))
        .returning({ id: horarios.id });
      return filas.length > 0;
    });
  }

  /** Bloque + grupo ya ocupado. */
  async existeGrupoEnBloque(
    ctx: TenantContext,
    bloqueId: string,
    grupoId: string,
  ): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: horarios.id })
        .from(horarios)
        .where(
          and(
            eq(horarios.colegioId, ctx.colegioId),
            eq(horarios.bloqueId, bloqueId),
            eq(horarios.grupoId, grupoId),
          ),
        )
        .limit(1);
      return fila !== undefined;
    });
  }

  /** Bloque + docente ya ocupado. */
  async existeDocenteEnBloque(
    ctx: TenantContext,
    bloqueId: string,
    docenteId: string,
  ): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: horarios.id })
        .from(horarios)
        .where(
          and(
            eq(horarios.colegioId, ctx.colegioId),
            eq(horarios.bloqueId, bloqueId),
            eq(horarios.docenteId, docenteId),
          ),
        )
        .limit(1);
      return fila !== undefined;
    });
  }

  async existeAulaEnBloque(ctx: TenantContext, bloqueId: string, aulaId: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: horarios.id })
        .from(horarios)
        .where(
          and(
            eq(horarios.colegioId, ctx.colegioId),
            eq(horarios.bloqueId, bloqueId),
            eq(horarios.aulaId, aulaId),
          ),
        )
        .limit(1);
      return fila !== undefined;
    });
  }

  async bloqueExiste(ctx: TenantContext, bloqueId: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: bloquesHorarios.id })
        .from(bloquesHorarios)
        .where(and(eq(bloquesHorarios.colegioId, ctx.colegioId), eq(bloquesHorarios.id, bloqueId)))
        .limit(1);
      return fila !== undefined;
    });
  }
}
