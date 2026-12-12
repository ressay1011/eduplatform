/**
 * RecuperacionRepository — cola de solicitudes de contraseña.
 *
 * La creación pública corre ANTES de conocer si el usuario existe: solo inserta
 * una fila RECIBIDA. El worker resuelve después con el tenant correcto. Las
 * lecturas del admin siempre van dentro de `withTenant`.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext, Tx } from '@eduplatform/database';
import {
  colegios,
  enlacesRecuperacion,
  sesiones,
  solicitudesRecuperacion,
  usuarios,
} from '@eduplatform/database';
import { and, asc, count, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { BaseRepository } from '../../shared/base.repository';
import { platformTenantContext } from '../../shared/platform-context';

export interface ColegioSolicitudRow {
  id: string;
  estado: string;
}

export interface SolicitudRecibidaRow {
  id: string;
  colegioId: string;
  identificador: string;
}

export interface UsuarioSolicitudRow {
  id: string;
  usuario: string;
  nombres: string | null;
  apellidos: string | null;
  esAdmin: boolean;
  emailContacto: string | null;
}

export interface SolicitudPendienteRow {
  id: string;
  usuarioId: string | null;
  usuario: string;
  emailContacto: string | null;
}

export interface SolicitudListadoRow {
  id: string;
  usuarioId: string | null;
  usuario: string;
  nombres: string | null;
  apellidos: string | null;
  emailContacto: string | null;
  creadaEn: Date;
}

export interface SolicitudPlataformaRow {
  id: string;
  colegioId: string;
  colegioNombre: string;
  colegioCodigo: string;
  usuarioId: string;
  usuario: string;
  nombres: string | null;
  apellidos: string | null;
  emailContacto: string | null;
  creadaEn: Date;
}

export interface EnlaceConsumidoRow {
  colegioId: string;
  usuarioId: string;
  solicitudId: string | null;
}

@Injectable()
export class RecuperacionRepository extends BaseRepository {
  /** Colegio público por código (vista pre-tenant, sin datos de usuarios). */
  async findColegioPorCodigo(codigo: string): Promise<ColegioSolicitudRow | null> {
    const filas = await this.db.execute(
      sql`SELECT id, estado FROM colegios_publico WHERE lower(codigo) = ${codigo.trim().toLowerCase()} LIMIT 1`,
    );
    const fila = filas[0];
    if (fila === undefined) return null;
    const id = fila['id'];
    const estado = fila['estado'];
    if (typeof id !== 'string' || typeof estado !== 'string') return null;
    return { id, estado };
  }

  /**
   * Inserta la intención sin mirar `usuarios`, con un cooldown por
   * colegio+identificador. El advisory lock serializa dos peticiones
   * simultáneas del mismo identificador y evita que ambas pasen el filtro
   * antes de que el índice único vea una fila abierta.
   */
  async encolar(colegioId: string, identificador: string, desde: Date): Promise<string | null> {
    const ctx: TenantContext = { colegioId, isPlatformAdmin: false };
    const normalizado = identificador.trim().toLowerCase();
    return this.withTenant(ctx, async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`${colegioId}:${normalizado}`}))`,
      );

      const recientes = await tx
        .select({ id: solicitudesRecuperacion.id })
        .from(solicitudesRecuperacion)
        .where(
          and(
            eq(solicitudesRecuperacion.colegioId, colegioId),
            sql`lower(${solicitudesRecuperacion.identificador}) = ${normalizado}`,
            gte(solicitudesRecuperacion.creadaEn, desde),
          ),
        )
        .limit(1);
      if (recientes.length > 0) return null;

      const filas = await tx
        .insert(solicitudesRecuperacion)
        .values({ colegioId, identificador: normalizado, estado: 'RECIBIDA' })
        .onConflictDoNothing()
        .returning({ id: solicitudesRecuperacion.id });
      return filas[0]?.id ?? null;
    });
  }

  /** Borra solicitudes ya cerradas; el worker no necesita conservarlas. */
  async limpiarAntiguas(antes: Date): Promise<number> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      const borradas = await tx
        .delete(solicitudesRecuperacion)
        .where(
          and(
            inArray(solicitudesRecuperacion.estado, [
              'DESCARTADA',
              'CANCELADA',
              'ATENDIDA',
              'ENVIADA',
            ]),
            lt(solicitudesRecuperacion.creadaEn, antes),
          ),
        )
        .returning({ id: solicitudesRecuperacion.id });
      return borradas.length;
    });
  }

  /**
   * Reclama atómicamente hasta `limite` filas RECIBIDAS. El `resuelta_en`
   * funciona como marca de reclamo mientras el worker las procesa: una fila
   * RECIBIDA con `resuelta_en` no nulo ya está tomada. `SKIP LOCKED` permite
   * que varias instancias de la API repartan el lote sin procesar dos veces la
   * misma solicitud.
   */
  async reclamarRecibidas(limite = 50): Promise<SolicitudRecibidaRow[]> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      const filas = await tx.execute(sql`
        WITH lote AS (
          SELECT id
          FROM solicitudes_recuperacion
          WHERE estado = 'RECIBIDA' AND resuelta_en IS NULL
          ORDER BY creada_en
          FOR UPDATE SKIP LOCKED
          LIMIT ${limite}
        )
        UPDATE solicitudes_recuperacion AS s
        SET resuelta_en = now()
        FROM lote
        WHERE s.id = lote.id
        RETURNING s.id, s.colegio_id, s.identificador
      `);
      return filas.flatMap((fila) => {
        const id = fila['id'];
        const colegioId = fila['colegio_id'];
        const identificador = fila['identificador'];
        return typeof id === 'string' &&
          typeof colegioId === 'string' &&
          typeof identificador === 'string'
          ? [{ id, colegioId, identificador }]
          : [];
      });
    });
  }

  /**
   * Devuelve a RECIBIDA los reclamos que llevan demasiado tiempo sin resolver.
   * Cubre el reinicio de una instancia o un worker que murió a mitad del lote.
   */
  async liberarReclamosVencidos(antes: Date): Promise<number> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      const filas = await tx
        .update(solicitudesRecuperacion)
        .set({ resueltaEn: null })
        .where(
          and(
            eq(solicitudesRecuperacion.estado, 'RECIBIDA'),
            lt(solicitudesRecuperacion.resueltaEn, antes),
          ),
        )
        .returning({ id: solicitudesRecuperacion.id });
      return filas.length;
    });
  }

  /** Busca la cuenta activa dentro de su colegio, después de responder. */
  async buscarUsuario(
    colegioId: string,
    identificador: string,
  ): Promise<UsuarioSolicitudRow | null> {
    const ctx: TenantContext = { colegioId, isPlatformAdmin: false };
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: usuarios.id,
          usuario: usuarios.usuario,
          nombres: usuarios.nombres,
          apellidos: usuarios.apellidos,
          esAdmin: usuarios.esAdmin,
          emailContacto: usuarios.emailContacto,
        })
        .from(usuarios)
        .where(
          and(
            eq(usuarios.colegioId, colegioId),
            sql`lower(${usuarios.usuario}) = ${identificador.trim().toLowerCase()}`,
            eq(usuarios.activo, true),
            isNull(usuarios.deletedAt),
          ),
        )
        .limit(1);
      return filas[0] ?? null;
    });
  }

  async marcarPendiente(
    solicitudId: string,
    colegioId: string,
    usuarioId: string,
    ambito: 'COLEGIO' | 'PLATAFORMA',
  ): Promise<void> {
    const ctx: TenantContext = { colegioId, isPlatformAdmin: false };
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(solicitudesRecuperacion)
        .set({
          usuarioId,
          ambito,
          estado: 'PENDIENTE',
          resueltaEn: new Date(),
        })
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.colegioId, colegioId),
            eq(solicitudesRecuperacion.estado, 'RECIBIDA'),
          ),
        );
    });
  }

  async marcarDescartada(solicitudId: string, colegioId: string): Promise<void> {
    const ctx: TenantContext = { colegioId, isPlatformAdmin: false };
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(solicitudesRecuperacion)
        .set({ estado: 'DESCARTADA', resueltaEn: new Date() })
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.colegioId, colegioId),
            eq(solicitudesRecuperacion.estado, 'RECIBIDA'),
          ),
        );
    });
  }

  async listarPendientes(ctx: TenantContext): Promise<SolicitudListadoRow[]> {
    return this.withTenant(ctx, async (tx) => {
      return tx
        .select({
          id: solicitudesRecuperacion.id,
          usuarioId: solicitudesRecuperacion.usuarioId,
          usuario: usuarios.usuario,
          nombres: usuarios.nombres,
          apellidos: usuarios.apellidos,
          emailContacto: usuarios.emailContacto,
          creadaEn: solicitudesRecuperacion.creadaEn,
        })
        .from(solicitudesRecuperacion)
        .innerJoin(usuarios, eq(usuarios.id, solicitudesRecuperacion.usuarioId))
        .where(
          and(
            eq(solicitudesRecuperacion.colegioId, ctx.colegioId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
            eq(solicitudesRecuperacion.ambito, 'COLEGIO'),
            eq(usuarios.colegioId, ctx.colegioId),
          ),
        )
        .orderBy(asc(solicitudesRecuperacion.creadaEn))
        .limit(100);
    });
  }

  async findPendiente(
    ctx: TenantContext,
    solicitudId: string,
  ): Promise<SolicitudPendienteRow | null> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          id: solicitudesRecuperacion.id,
          usuarioId: solicitudesRecuperacion.usuarioId,
          usuario: usuarios.usuario,
          emailContacto: usuarios.emailContacto,
        })
        .from(solicitudesRecuperacion)
        .innerJoin(usuarios, eq(usuarios.id, solicitudesRecuperacion.usuarioId))
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.colegioId, ctx.colegioId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
          ),
        )
        .limit(1);
      return filas[0] ?? null;
    });
  }

  async atender(ctx: TenantContext, solicitudId: string, atendidaPorId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(solicitudesRecuperacion)
        .set({
          estado: 'ATENDIDA',
          atendidaEn: new Date(),
          atendidaPorId,
        })
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.colegioId, ctx.colegioId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
          ),
        );
    });
  }

  /** La solicitud ya salió por correo o tiene un enlace generado: no va a la cola. */
  async marcarEnviada(
    solicitudId: string,
    colegioId: string,
    usuarioId: string,
    ambito: 'COLEGIO' | 'PLATAFORMA',
  ): Promise<void> {
    const ctx: TenantContext = { colegioId, isPlatformAdmin: false };
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(solicitudesRecuperacion)
        .set({
          usuarioId,
          ambito,
          estado: 'ENVIADA',
          resueltaEn: new Date(),
        })
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.colegioId, colegioId),
            inArray(solicitudesRecuperacion.estado, ['RECIBIDA', 'PENDIENTE']),
          ),
        );
    });
  }

  /** Crea un enlace de un solo uso; invalida los anteriores del mismo usuario. */
  async crearEnlace(datos: {
    colegioId: string;
    usuarioId: string;
    solicitudId: string | null;
    tokenHash: string;
    expiraEn: Date;
    revocarSesiones: boolean;
    /** Si viene, invalida la contraseña anterior hasta que se use el enlace. */
    passwordHash?: string | null;
  }): Promise<void> {
    await this.withTenant(platformTenantContext(), async (tx) => {
      await tx
        .update(enlacesRecuperacion)
        .set({ usadoEn: new Date() })
        .where(
          and(
            eq(enlacesRecuperacion.colegioId, datos.colegioId),
            eq(enlacesRecuperacion.usuarioId, datos.usuarioId),
            isNull(enlacesRecuperacion.usadoEn),
          ),
        );
      await tx.insert(enlacesRecuperacion).values({
        colegioId: datos.colegioId,
        usuarioId: datos.usuarioId,
        solicitudId: datos.solicitudId,
        tokenHash: datos.tokenHash,
        expiraEn: datos.expiraEn,
      });
      if (datos.passwordHash !== null && datos.passwordHash !== undefined) {
        await tx
          .update(usuarios)
          .set({
            passwordHash: datos.passwordHash,
            debeCambiarPassword: true,
            intentosFallidos: 0,
            bloqueadoHasta: null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(usuarios.colegioId, datos.colegioId),
              eq(usuarios.id, datos.usuarioId),
              isNull(usuarios.deletedAt),
            ),
          );
      }
      if (datos.revocarSesiones) {
        await this.revocarSesionesTx(tx, datos.colegioId, datos.usuarioId);
      }
    });
  }

  /** Revoca las sesiones del usuario dentro de una transacción ya abierta. */
  private async revocarSesionesTx(tx: Tx, colegioId: string, usuarioId: string): Promise<void> {
    await tx
      .update(sesiones)
      .set({ revocadaEn: new Date() })
      .where(
        and(
          eq(sesiones.colegioId, colegioId),
          eq(sesiones.usuarioId, usuarioId),
          isNull(sesiones.revocadaEn),
        ),
      );
  }

  /**
   * Comprueba si el token corresponde a un enlace vigente, sin consumirlo. La
   * usamos antes de pagar bcrypt: un token inventado responde 400 sin gastar
   * CPU. El canje real sigue siendo atómico y de un solo uso.
   */
  async estaEnlaceVigente(tokenHash: string): Promise<boolean> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      const filas = await tx
        .select({ id: enlacesRecuperacion.id })
        .from(enlacesRecuperacion)
        .where(
          and(
            eq(enlacesRecuperacion.tokenHash, tokenHash),
            isNull(enlacesRecuperacion.usadoEn),
            sql`${enlacesRecuperacion.expiraEn} > now()`,
          ),
        )
        .limit(1);
      return filas.length > 0;
    });
  }

  /**
   * Canje atómico: el enlace se marca usado y la contraseña se cambia en la
   * misma transacción. Devuelve null si el token no existe, expiró o ya se usó.
   * Si el usuario ya no está activo, la transacción se revierte (throw).
   */
  async usarEnlace(tokenHash: string, passwordHash: string): Promise<EnlaceConsumidoRow | null> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      const enlaces = await tx
        .update(enlacesRecuperacion)
        .set({ usadoEn: new Date() })
        .where(
          and(
            eq(enlacesRecuperacion.tokenHash, tokenHash),
            isNull(enlacesRecuperacion.usadoEn),
            sql`${enlacesRecuperacion.expiraEn} > now()`,
          ),
        )
        .returning({
          colegioId: enlacesRecuperacion.colegioId,
          usuarioId: enlacesRecuperacion.usuarioId,
          solicitudId: enlacesRecuperacion.solicitudId,
        });
      const enlace = enlaces[0];
      if (enlace === undefined) return null;

      const usuariosActualizados = await tx
        .update(usuarios)
        .set({
          passwordHash,
          debeCambiarPassword: false,
          intentosFallidos: 0,
          bloqueadoHasta: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(usuarios.id, enlace.usuarioId),
            eq(usuarios.colegioId, enlace.colegioId),
            eq(usuarios.activo, true),
            isNull(usuarios.deletedAt),
          ),
        )
        .returning({ id: usuarios.id });
      if (usuariosActualizados[0] === undefined) {
        throw new Error('USUARIO_INACTIVO');
      }

      await this.revocarSesionesTx(tx, enlace.colegioId, enlace.usuarioId);

      if (enlace.solicitudId !== null) {
        await tx
          .update(solicitudesRecuperacion)
          .set({ estado: 'ATENDIDA', atendidaEn: new Date() })
          .where(
            and(
              eq(solicitudesRecuperacion.id, enlace.solicitudId),
              eq(solicitudesRecuperacion.colegioId, enlace.colegioId),
              eq(solicitudesRecuperacion.estado, 'ENVIADA'),
            ),
          );
      }
      return enlace;
    });
  }

  async cancelar(ctx: TenantContext, solicitudId: string): Promise<boolean> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .update(solicitudesRecuperacion)
        .set({ estado: 'CANCELADA', resueltaEn: new Date() })
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.colegioId, ctx.colegioId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
          ),
        )
        .returning({ id: solicitudesRecuperacion.id });
      return filas.length > 0;
    });
  }

  async contarPendientes(ctx: TenantContext): Promise<number> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({ valor: count() })
        .from(solicitudesRecuperacion)
        .where(
          and(
            eq(solicitudesRecuperacion.colegioId, ctx.colegioId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
            eq(solicitudesRecuperacion.ambito, 'COLEGIO'),
          ),
        );
      return Number(filas[0]?.valor ?? 0);
    });
  }

  // -------------------------------------------------------------------------
  // Cola de plataforma: solicitudes del admin que no puede atender su colegio.
  // -------------------------------------------------------------------------

  async listarPendientesPlataforma(): Promise<SolicitudPlataformaRow[]> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      return tx
        .select({
          id: solicitudesRecuperacion.id,
          colegioId: solicitudesRecuperacion.colegioId,
          colegioNombre: colegios.nombre,
          colegioCodigo: colegios.codigo,
          usuarioId: usuarios.id,
          usuario: usuarios.usuario,
          nombres: usuarios.nombres,
          apellidos: usuarios.apellidos,
          emailContacto: usuarios.emailContacto,
          creadaEn: solicitudesRecuperacion.creadaEn,
        })
        .from(solicitudesRecuperacion)
        .innerJoin(colegios, eq(colegios.id, solicitudesRecuperacion.colegioId))
        .innerJoin(usuarios, eq(usuarios.id, solicitudesRecuperacion.usuarioId))
        .where(
          and(
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
            eq(solicitudesRecuperacion.ambito, 'PLATAFORMA'),
            eq(usuarios.esAdmin, true),
          ),
        )
        .orderBy(asc(solicitudesRecuperacion.creadaEn))
        .limit(100);
    });
  }

  async findPendientePlataforma(solicitudId: string): Promise<{
    id: string;
    colegioId: string;
    usuarioId: string;
    emailContacto: string | null;
  } | null> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      const filas = await tx
        .select({
          id: solicitudesRecuperacion.id,
          colegioId: solicitudesRecuperacion.colegioId,
          usuarioId: solicitudesRecuperacion.usuarioId,
          emailContacto: usuarios.emailContacto,
        })
        .from(solicitudesRecuperacion)
        .innerJoin(usuarios, eq(usuarios.id, solicitudesRecuperacion.usuarioId))
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
            eq(solicitudesRecuperacion.ambito, 'PLATAFORMA'),
          ),
        )
        .limit(1);
      const fila = filas[0];
      if (fila === undefined || fila.usuarioId === null) return null;
      return {
        id: fila.id,
        colegioId: fila.colegioId,
        usuarioId: fila.usuarioId,
        emailContacto: fila.emailContacto,
      };
    });
  }

  async marcarEnviadaPlataforma(solicitudId: string, usuarioId: string): Promise<void> {
    await this.withTenant(platformTenantContext(), async (tx) => {
      await tx
        .update(solicitudesRecuperacion)
        .set({ estado: 'ENVIADA', usuarioId, resueltaEn: new Date() })
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
            eq(solicitudesRecuperacion.ambito, 'PLATAFORMA'),
          ),
        );
    });
  }

  async atenderPlataforma(solicitudId: string, plataformaUsuarioId: string): Promise<void> {
    await this.withTenant(platformTenantContext(), async (tx) => {
      await tx
        .update(solicitudesRecuperacion)
        .set({
          estado: 'ATENDIDA',
          atendidaEn: new Date(),
          atendidaPorPlataformaId: plataformaUsuarioId,
        })
        .where(
          and(
            eq(solicitudesRecuperacion.id, solicitudId),
            eq(solicitudesRecuperacion.estado, 'PENDIENTE'),
            eq(solicitudesRecuperacion.ambito, 'PLATAFORMA'),
          ),
        );
    });
  }
}
