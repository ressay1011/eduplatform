/**
 * DocumentosRepository — plantillas, emisión e historial de certificados.
 * El código de verificación se genera con `node:crypto`, nunca con Math.random.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  aniosLectivos,
  certificados,
  colegios,
  estudiantes,
  plantillasCertificados,
  usuarios,
} from '@eduplatform/database';
import { and, asc, desc, eq, like, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import {
  anioLocal,
  EstadoCertificado,
  type CertificadoDetalle,
  type CertificadoEmitido,
  type CrearPlantillaRequest,
  type EmitirCertificadoRequest,
  type ListarCertificadosQuery,
  type PlantillaDocumento,
} from '@eduplatform/types';
import { BaseRepository } from '../../shared/base.repository';
import { siguienteConsecutivo } from './consecutivo';
import type { FilaVerificacion } from './documentos.mapper';

function nuevoCodigo(): string {
  return randomBytes(9).toString('base64url');
}

@Injectable()
export class DocumentosRepository extends BaseRepository {
  async plantillas(ctx: TenantContext): Promise<PlantillaDocumento[]> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: plantillasCertificados.id,
          tipo: plantillasCertificados.tipo,
          nombre: plantillasCertificados.nombre,
          contenidoHtml: plantillasCertificados.contenidoHtml,
          activa: plantillasCertificados.activa,
        })
        .from(plantillasCertificados)
        .where(eq(plantillasCertificados.colegioId, ctx.colegioId))
        .orderBy(asc(plantillasCertificados.tipo), asc(plantillasCertificados.nombre));
      return filas as PlantillaDocumento[];
    });
  }

  async crearPlantilla(ctx: TenantContext, datos: CrearPlantillaRequest): Promise<{ id: string }> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .insert(plantillasCertificados)
        .values({
          colegioId: ctx.colegioId,
          tipo: datos.tipo,
          nombre: datos.nombre,
          contenidoHtml: datos.contenidoHtml,
          activa: datos.activa,
        })
        .returning({ id: plantillasCertificados.id });
      if (fila === undefined) throw new Error('No se pudo crear la plantilla');
      return fila;
    });
  }

  async plantilla(ctx: TenantContext, id: string): Promise<PlantillaDocumento | null> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({
          id: plantillasCertificados.id,
          tipo: plantillasCertificados.tipo,
          nombre: plantillasCertificados.nombre,
          contenidoHtml: plantillasCertificados.contenidoHtml,
          activa: plantillasCertificados.activa,
        })
        .from(plantillasCertificados)
        .where(
          and(
            eq(plantillasCertificados.colegioId, ctx.colegioId),
            eq(plantillasCertificados.id, id),
          ),
        )
        .limit(1);
      return (fila as PlantillaDocumento | undefined) ?? null;
    });
  }

  async estudianteExiste(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: estudiantes.id })
        .from(estudiantes)
        .where(and(eq(estudiantes.colegioId, ctx.colegioId), eq(estudiantes.id, id)))
        .limit(1);
      return fila !== undefined;
    });
  }

  async anioExiste(ctx: TenantContext, id: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({ id: aniosLectivos.id })
        .from(aniosLectivos)
        .where(and(eq(aniosLectivos.colegioId, ctx.colegioId), eq(aniosLectivos.id, id)))
        .limit(1);
      return fila !== undefined;
    });
  }

  async emitir(
    ctx: TenantContext,
    datos: EmitirCertificadoRequest,
    generadoPorId: string,
  ): Promise<{ id: string; codigoVerificacion: string; consecutivo: string }> {
    return this.withTenant(ctx, async (tx) => {
      for (let intento = 0; intento < 3; intento += 1) {
        const codigo = nuevoCodigo();
        // Secuencia anual por colegio. El UNIQUE decide si dos emisiones
        // simultáneas calcularon el mismo folio; en ese caso el bucle reintenta
        // y vuelve a leer el máximo ya confirmado.
        const anio = anioLocal();
        const [ultimo] = await tx
          .select({ consecutivo: certificados.consecutivo })
          .from(certificados)
          .where(
            and(
              eq(certificados.colegioId, ctx.colegioId),
              like(certificados.consecutivo, `${anio}-%`),
            ),
          )
          .orderBy(desc(certificados.consecutivo))
          .limit(1);
        const consecutivo = siguienteConsecutivo(ultimo?.consecutivo, anio);

        try {
          const [fila] = await tx
            .insert(certificados)
            .values({
              colegioId: ctx.colegioId,
              plantillaId: datos.plantillaId,
              estudianteId: datos.estudianteId,
              anioLectivoId: datos.anioLectivoId ?? null,
              codigoVerificacion: codigo,
              consecutivo,
              generadoPorId,
            })
            .returning({
              id: certificados.id,
              codigoVerificacion: certificados.codigoVerificacion,
              consecutivo: certificados.consecutivo,
            });
          if (fila === undefined) throw new Error('No se pudo emitir el certificado');
          return fila;
        } catch (error) {
          const codigoError =
            typeof error === 'object' && error !== null
              ? (Reflect.get(error, 'code') ??
                Reflect.get(Reflect.get(error, 'cause') ?? {}, 'code'))
              : undefined;
          if (codigoError !== '23505' || intento === 2) throw error;
        }
      }
      throw new Error('No se pudo generar un código y folio únicos');
    });
  }

  async detalle(ctx: TenantContext, id: string): Promise<CertificadoDetalle | null> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .select({
          id: certificados.id,
          tipo: plantillasCertificados.tipo,
          estado: certificados.estado,
          nombrePlantilla: plantillasCertificados.nombre,
          contenidoHtml: plantillasCertificados.contenidoHtml,
          colegio: colegios.nombre,
          estudiante: sql<string>`trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos}))`,
          codigoVerificacion: certificados.codigoVerificacion,
          consecutivo: certificados.consecutivo,
          fechaGeneracion: certificados.fechaGeneracion,
          pdfUrl: certificados.pdfUrl,
        })
        .from(certificados)
        .innerJoin(plantillasCertificados, eq(plantillasCertificados.id, certificados.plantillaId))
        .innerJoin(colegios, eq(colegios.id, certificados.colegioId))
        .innerJoin(estudiantes, eq(estudiantes.id, certificados.estudianteId))
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .where(and(eq(certificados.colegioId, ctx.colegioId), eq(certificados.id, id)))
        .limit(1);
      return fila === undefined
        ? null
        : ({
            ...fila,
            fechaGeneracion: fila.fechaGeneracion.toISOString(),
          } as CertificadoDetalle);
    });
  }

  async listar(
    ctx: TenantContext,
    filtros: ListarCertificadosQuery,
  ): Promise<CertificadoEmitido[]> {
    return this.withTenant(ctx, async (tx) => {
      const condiciones = [eq(certificados.colegioId, ctx.colegioId)];
      if (filtros.estudianteId !== undefined) {
        condiciones.push(eq(certificados.estudianteId, filtros.estudianteId));
      }
      const filas = await tx
        .select({
          id: certificados.id,
          tipo: plantillasCertificados.tipo,
          estado: certificados.estado,
          nombrePlantilla: plantillasCertificados.nombre,
          estudianteId: certificados.estudianteId,
          estudianteNombre: sql<string>`trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos}))`,
          codigoVerificacion: certificados.codigoVerificacion,
          consecutivo: certificados.consecutivo,
          fechaGeneracion: certificados.fechaGeneracion,
          pdfUrl: certificados.pdfUrl,
        })
        .from(certificados)
        .innerJoin(plantillasCertificados, eq(plantillasCertificados.id, certificados.plantillaId))
        .innerJoin(estudiantes, eq(estudiantes.id, certificados.estudianteId))
        .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
        .where(and(...condiciones))
        .orderBy(desc(certificados.fechaGeneracion))
        .limit(200);
      return filas.map((fila) => ({
        ...fila,
        fechaGeneracion: fila.fechaGeneracion.toISOString(),
      })) as CertificadoEmitido[];
    });
  }

  /** Verificación pública por código: no requiere sesión ni revela datos extra. */
  async verificar(codigo: string): Promise<FilaVerificacion | null> {
    return this.withTenant(
      {
        colegioId: '00000000-0000-0000-0000-000000000000',
        // Única lectura cross-tenant deliberada: verificación pública de un
        // código aleatorio. No se reutiliza para ningún flujo con sesión.
        isPlatformAdmin: true,
      },
      async (tx) => {
        const [fila] = await tx
          .select({
            codigo: certificados.codigoVerificacion,
            tipo: plantillasCertificados.tipo,
            nombre: plantillasCertificados.nombre,
            colegio: sql<string>`coalesce(nullif(trim(${colegios.nombreOficial}), ''), ${colegios.nombre})`,
            colegioCorto: colegios.nombre,
            estudiante: sql<string>`trim(concat(${usuarios.nombres}, ' ', ${usuarios.apellidos}))`,
            tipoDocumento: usuarios.tipoDocumento,
            numeroDocumento: usuarios.numeroDocumento,
            estado: certificados.estado,
            fechaGeneracion: certificados.fechaGeneracion,
            consecutivo: certificados.consecutivo,
            fechaAnulacion: certificados.anuladoEn,
          })
          .from(certificados)
          .innerJoin(
            plantillasCertificados,
            eq(plantillasCertificados.id, certificados.plantillaId),
          )
          .innerJoin(colegios, eq(colegios.id, certificados.colegioId))
          .innerJoin(estudiantes, eq(estudiantes.id, certificados.estudianteId))
          .innerJoin(usuarios, eq(usuarios.id, estudiantes.usuarioId))
          .where(eq(certificados.codigoVerificacion, codigo))
          .limit(1);
        return fila ?? null;
      },
    );
  }

  /**
   * Anula un certificado vigente del colegio. Devuelve null si ya estaba
   * anulado o no existe; el servicio decide el 404/409 antes y después.
   */
  async anular(
    ctx: TenantContext,
    id: string,
    motivo: string,
    usuarioId: string,
  ): Promise<{ id: string; estado: EstadoCertificado } | null> {
    return this.withTenant(ctx, async (tx) => {
      const [fila] = await tx
        .update(certificados)
        .set({
          estado: EstadoCertificado.ANULADO,
          anuladoEn: new Date(),
          anuladoPorId: usuarioId,
          motivoAnulacion: motivo,
        })
        .where(
          and(
            eq(certificados.colegioId, ctx.colegioId),
            eq(certificados.id, id),
            eq(certificados.estado, EstadoCertificado.VIGENTE),
          ),
        )
        .returning({ id: certificados.id, estado: certificados.estado });
      return fila ?? null;
    });
  }
}
