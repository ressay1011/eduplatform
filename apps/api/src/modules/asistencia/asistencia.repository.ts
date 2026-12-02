/**
 * AsistenciaRepository — planilla diaria y upsert por (grupo, estudiante, fecha).
 * La tabla es opcional por colegio; el módulo no la exige para el resto.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  asistenciasDiarias,
  docentesAsignaturasGrupos,
  estudiantes,
  grupos,
  grados,
  matriculas,
  usuarios,
} from '@eduplatform/database';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type {
  FilaAsistencia,
  GuardarAsistenciaRequest,
  PlanillaAsistencia,
  ResumenAsistencia,
} from '@eduplatform/types';
import { BaseRepository } from '../../shared/base.repository';

@Injectable()
export class AsistenciaRepository extends BaseRepository {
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

  async docenteDictaGrupo(
    ctx: TenantContext,
    docenteId: string,
    grupoId: string,
  ): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: docentesAsignaturasGrupos.id })
        .from(docentesAsignaturasGrupos)
        .where(
          and(
            eq(docentesAsignaturasGrupos.colegioId, ctx.colegioId),
            eq(docentesAsignaturasGrupos.docenteId, docenteId),
            eq(docentesAsignaturasGrupos.grupoId, grupoId),
          ),
        )
        .limit(1);
      return fila !== undefined;
    });
  }

  async planilla(
    ctx: TenantContext,
    grupoId: string,
    fecha: string,
  ): Promise<PlanillaAsistencia | null> {
    return this.withTenant(ctx, async (tx) => {
      const [grupo] = await tx
        .select({
          id: grupos.id,
          nombre: grupos.letra,
          gradoNumero: grados.numero,
        })
        .from(grupos)
        .innerJoin(grados, eq(grados.id, grupos.gradoId))
        .where(and(eq(grupos.colegioId, ctx.colegioId), eq(grupos.id, grupoId)))
        .limit(1);
      if (grupo === undefined) return null;
      const filas = await tx
        .select({
          estudianteId: estudiantes.id,
          nombres: usuarios.nombres,
          apellidos: usuarios.apellidos,
          numeroDocumento: usuarios.numeroDocumento,
          estado: asistenciasDiarias.estado,
        })
        .from(matriculas)
        .innerJoin(estudiantes, eq(estudiantes.id, matriculas.estudianteId))
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .leftJoin(
          asistenciasDiarias,
          and(
            eq(asistenciasDiarias.colegioId, ctx.colegioId),
            eq(asistenciasDiarias.grupoId, grupoId),
            eq(asistenciasDiarias.estudianteId, estudiantes.id),
            eq(asistenciasDiarias.fecha, fecha),
          ),
        )
        .where(
          and(
            eq(matriculas.colegioId, ctx.colegioId),
            eq(matriculas.grupoId, grupoId),
            eq(matriculas.estado, 'MATRICULADO'),
            isNull(usuarios.deletedAt),
          ),
        )
        .orderBy(asc(usuarios.apellidos), asc(usuarios.nombres));
      const estudiantesPlanilla = filas.map((fila) => ({
        ...fila,
        nombres: fila.nombres ?? '',
        apellidos: fila.apellidos ?? '',
        numeroDocumento: fila.numeroDocumento ?? '',
      })) as FilaAsistencia[];
      return {
        grupoId,
        grupoNombre: `${grupo.gradoNumero}° ${grupo.nombre}`,
        fecha,
        estudiantes: estudiantesPlanilla,
        resumen: this.resumir(estudiantesPlanilla),
      };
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

  async guardar(
    ctx: TenantContext,
    datos: GuardarAsistenciaRequest,
    registradoPorId: string,
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      for (const fila of datos.registros) {
        await tx
          .insert(asistenciasDiarias)
          .values({
            colegioId: ctx.colegioId,
            grupoId: datos.grupoId,
            estudianteId: fila.estudianteId,
            fecha: datos.fecha,
            estado: fila.estado,
            registradoPorId,
          })
          .onConflictDoUpdate({
            target: [
              asistenciasDiarias.grupoId,
              asistenciasDiarias.estudianteId,
              asistenciasDiarias.fecha,
            ],
            set: { estado: fila.estado, registradoPorId, updatedAt: new Date() },
          });
      }
    });
  }

  private resumir(filas: FilaAsistencia[]): ResumenAsistencia {
    const resumen: ResumenAsistencia = {
      total: filas.length,
      presentes: 0,
      ausentes: 0,
      justificados: 0,
      tarde: 0,
      sinRegistrar: 0,
    };
    for (const fila of filas) {
      if (fila.estado === 'PRESENTE') resumen.presentes += 1;
      else if (fila.estado === 'AUSENTE') resumen.ausentes += 1;
      else if (fila.estado === 'AUSENTE_JUSTIFICADO') resumen.justificados += 1;
      else if (fila.estado === 'TARDE') resumen.tarde += 1;
      else resumen.sinRegistrar += 1;
    }
    return resumen;
  }
}
