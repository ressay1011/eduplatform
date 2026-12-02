/**
 * AuthRepository — acceso a datos del módulo auth (solo DB, sin HttpException).
 *
 * Nota multi-tenant: el login y la validación de sesión ocurren ANTES de
 * conocer el colegio activo; esas dos lecturas usan las vistas pre-tenant
 * `colegios_publico` / `sesiones_auth` (SQL con justificación: columnas
 * públicas explícitas — ver sql/0001_rls_policies.sql §6). Todo lo demás
 * corre dentro de `withTenant` con filtro explícito por colegio_id.
 */
import { Injectable } from '@nestjs/common';
import type { PaletaColegio } from '@eduplatform/types';
import type { TenantContext } from '@eduplatform/database';
import { and, eq, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import {
  colegios,
  permisos,
  plataformaUsuarios,
  sesiones,
  usuarios,
  usuariosPermisos,
} from '@eduplatform/database';
import { BaseRepository } from '../../shared/base.repository';
import { platformTenantContext } from '../../shared/platform-context';

/** Fila de la vista `colegios_publico` (solo branding/estado). */
export interface ColegioPublicoRow {
  id: string;
  nombre: string;
  codigoDane: string | null;
  /** Código estable del colegio: es lo que resuelve el login. */
  codigo: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  tertiaryColor: string | null;
  palette: PaletaColegio | null;
  estado: string;
  municipio: string;
  departamento: string;
}

/** Fila de la vista `sesiones_auth`. */
export interface SesionAuthRow {
  id: string;
  colegioId: string | null;
  usuarioId: string | null;
  plataformaUsuarioId: string | null;
  expiraEn: Date;
  revocadaEn: Date | null;
  ultimaActividadEn: Date;
  recordar: boolean;
}

/** Usuario de colegio con los campos que el auth necesita (incluye hash). */
export interface UsuarioAuthRow {
  id: string;
  colegioId: string;
  usuario: string;
  emailContacto: string | null;
  passwordHash: string;
  nombres: string | null;
  apellidos: string | null;
  esAdmin: boolean;
  activo: boolean;
  debeCambiarPassword: boolean;
  intentosFallidos: number;
  bloqueadoHasta: Date | null;
}

/** Colegio con los campos que el auth necesita. */
export interface ColegioAuthRow {
  id: string;
  nombre: string;
  codigoDane: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  tertiaryColor: string | null;
  palette: PaletaColegio | null;
  estado: string;
}

/** Usuario con lo mínimo para armar la sesión (sin hash ni contadores). */
export interface UsuarioContextoRow {
  id: string;
  colegioId: string;
  usuario: string;
  emailContacto: string | null;
  nombres: string | null;
  apellidos: string | null;
  esAdmin: boolean;
  debeCambiarPassword: boolean;
  activo: boolean;
}

/** Todo lo que la validación de sesión necesita, en una sola lectura. */
export interface ContextoDeSesion {
  usuario: UsuarioContextoRow | null;
  colegio: ColegioAuthRow | null;
  permisos: string[];
}

/** Usuario de plataforma con los campos que el auth necesita (incluye hash). */
export interface PlataformaUsuarioRow {
  id: string;
  usuario: string;
  email: string;
  nombreCompleto: string;
  rol: string;
  activo: boolean;
  debeCambiarPassword: boolean;
  passwordHash: string;
  fotoUrl: string | null;
}

const USUARIO_COLUMNS = {
  id: usuarios.id,
  colegioId: usuarios.colegioId,
  usuario: usuarios.usuario,
  emailContacto: usuarios.emailContacto,
  passwordHash: usuarios.passwordHash,
  nombres: usuarios.nombres,
  apellidos: usuarios.apellidos,
  esAdmin: usuarios.esAdmin,
  activo: usuarios.activo,
  debeCambiarPassword: usuarios.debeCambiarPassword,
  intentosFallidos: usuarios.intentosFallidos,
  bloqueadoHasta: usuarios.bloqueadoHasta,
} as const;

const COLEGIO_COLUMNS = {
  id: colegios.id,
  nombre: colegios.nombre,
  codigoDane: colegios.codigoDane,
  codigo: colegios.codigo,
  primaryColor: colegios.primaryColor,
  secondaryColor: colegios.secondaryColor,
  tertiaryColor: colegios.tertiaryColor,
  palette: colegios.palette,
  estado: colegios.estado,
} as const;

/** Columnas del usuario para el contexto de sesión: sin hash ni contadores. */
const USUARIO_CONTEXTO_COLUMNS = {
  id: usuarios.id,
  colegioId: usuarios.colegioId,
  usuario: usuarios.usuario,
  emailContacto: usuarios.emailContacto,
  nombres: usuarios.nombres,
  apellidos: usuarios.apellidos,
  esAdmin: usuarios.esAdmin,
  debeCambiarPassword: usuarios.debeCambiarPassword,
  activo: usuarios.activo,
} as const;

const PLATAFORMA_COLUMNS = {
  id: plataformaUsuarios.id,
  usuario: plataformaUsuarios.usuario,
  email: plataformaUsuarios.email,
  nombreCompleto: plataformaUsuarios.nombreCompleto,
  rol: plataformaUsuarios.rol,
  activo: plataformaUsuarios.activo,
  debeCambiarPassword: plataformaUsuarios.debeCambiarPassword,
  passwordHash: plataformaUsuarios.passwordHash,
  fotoUrl: plataformaUsuarios.fotoUrl,
} as const;

@Injectable()
export class AuthRepository extends BaseRepository {
  // ------------------------------------------------------------------
  // Lecturas pre-tenant (vistas) — login y validación de sesión
  // ------------------------------------------------------------------

  /** Colegio por **código** (sin caja), con solo los datos públicos del login. */
  async findColegioPublico(codigo: string): Promise<ColegioPublicoRow | null> {
    const filas = await this.db.execute(
      sql`SELECT id, nombre, codigo, codigo_dane, logo_url, primary_color, secondary_color, tertiary_color, palette, estado, municipio, departamento
          FROM colegios_publico WHERE lower(codigo) = ${codigo.trim().toLowerCase()} LIMIT 1`,
    );
    return this.mapearColegioPublico(filas[0]);
  }

  /** Normaliza una fila cruda de `colegios_publico` al contrato interno. */
  private mapearColegioPublico(
    fila: Record<string, unknown> | undefined,
  ): ColegioPublicoRow | null {
    if (fila === undefined) return null;
    const logo = fila['logo_url'];
    const color = fila['primary_color'];
    const secundario = fila['secondary_color'];
    const terciario = fila['tertiary_color'];
    const paleta = fila['palette'];
    const dane = fila['codigo_dane'];
    return {
      id: String(fila['id']),
      nombre: String(fila['nombre']),
      // Sin DANE (alta manual) viaja como '' — nunca la cadena «null».
      codigoDane: dane === null || dane === undefined ? '' : String(dane),
      codigo: String(fila['codigo']),
      logoUrl: logo === null || logo === undefined ? null : String(logo),
      primaryColor: color === null || color === undefined ? null : String(color),
      secondaryColor: secundario === null || secundario === undefined ? null : String(secundario),
      tertiaryColor: terciario === null || terciario === undefined ? null : String(terciario),
      // JSONB: el driver ya entrega el objeto; si no es uno, se ignora.
      palette: paleta !== null && typeof paleta === 'object' ? (paleta as PaletaColegio) : null,
      estado: String(fila['estado']),
      municipio: String(fila['municipio']),
      departamento: String(fila['departamento']),
    };
  }

  /** Sesión por hash de token (validación de la cookie). */
  async findSesionAuth(tokenHash: string): Promise<SesionAuthRow | null> {
    const filas = await this.db.execute(
      sql`SELECT id, colegio_id, usuario_id, plataforma_usuario_id, expira_en, revocada_en, ultima_actividad_en, recordar
          FROM sesiones_auth WHERE token_hash = ${tokenHash} LIMIT 1`,
    );
    const fila = filas[0];
    if (fila === undefined) return null;
    return {
      id: String(fila['id']),
      colegioId: nullableString(fila['colegio_id']),
      usuarioId: nullableString(fila['usuario_id']),
      plataformaUsuarioId: nullableString(fila['plataforma_usuario_id']),
      expiraEn: aFecha(fila['expira_en']),
      revocadaEn: nullableFecha(fila['revocada_en']),
      ultimaActividadEn: aFecha(fila['ultima_actividad_en']),
      recordar: fila['recordar'] === true,
    };
  }

  // ------------------------------------------------------------------
  // Usuarios de colegio (tenant)
  // ------------------------------------------------------------------

  /** Usuario por id dentro del colegio. */
  async findUsuarioPorId(ctx: TenantContext, usuarioId: string): Promise<UsuarioAuthRow | null> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select(USUARIO_COLUMNS)
        .from(usuarios)
        .where(and(eq(usuarios.colegioId, ctx.colegioId), eq(usuarios.id, usuarioId)))
        .limit(1);
      return filas[0] ?? null;
    });
  }

  /** Usuario + colegio en una sola transacción (camino de login). */
  async findUsuarioYColegio(
    ctx: TenantContext,
    usuario: string,
  ): Promise<{ usuario: UsuarioAuthRow; colegio: ColegioAuthRow } | null> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({ usuario: USUARIO_COLUMNS, colegio: COLEGIO_COLUMNS })
        .from(usuarios)
        .innerJoin(colegios, eq(colegios.id, usuarios.colegioId))
        .where(
          and(
            eq(usuarios.colegioId, ctx.colegioId),
            sql`lower(${usuarios.usuario}) = ${usuario.trim().toLowerCase()}`,
          ),
        )
        .limit(1);
      return filas[0] ?? null;
    });
  }

  /** Usuario + colegio + permisos en **una** consulta y **una** transacción.
   * Antes eran tres `withTenant` seguidos (12 viajes a la base solo para
   * resolver quién eres, en cada petición autenticada).
   *
   * El LEFT JOIN con los permisos devuelve una fila por permiso: usuario y
   * colegio se leen de la primera y los permisos se recogen de todas.
   */
  async findContextoDeSesion(ctx: TenantContext, usuarioId: string): Promise<ContextoDeSesion> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select({
          usuario: USUARIO_CONTEXTO_COLUMNS,
          colegio: COLEGIO_COLUMNS,
          permiso: permisos.codigo,
        })
        .from(usuarios)
        .innerJoin(colegios, eq(colegios.id, usuarios.colegioId))
        .leftJoin(
          usuariosPermisos,
          and(
            eq(usuariosPermisos.usuarioId, usuarios.id),
            eq(usuariosPermisos.colegioId, ctx.colegioId),
          ),
        )
        .leftJoin(permisos, eq(permisos.id, usuariosPermisos.permisoId))
        .where(and(eq(usuarios.colegioId, ctx.colegioId), eq(usuarios.id, usuarioId)));

      const primera = filas[0];
      if (primera === undefined) return { usuario: null, colegio: null, permisos: [] };
      return {
        usuario: primera.usuario,
        colegio: primera.colegio,
        permisos: filas.map((f) => f.permiso).filter((p): p is string => p !== null),
      };
    });
  }

  // ------------------------------------------------------------------
  // Escrituras de login / sesión
  // ------------------------------------------------------------------

  /** Suma un intento fallido (y bloquea si se alcanzó el máximo). */
  async registrarLoginFallido(
    ctx: TenantContext,
    usuarioId: string,
    intentos: number,
    bloqueadoHasta: Date | null,
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(usuarios)
        .set({ intentosFallidos: intentos, bloqueadoHasta, updatedAt: new Date() })
        .where(and(eq(usuarios.colegioId, ctx.colegioId), eq(usuarios.id, usuarioId)));
    });
  }

  /** Login exitoso: resetea intentos y registra último acceso. */
  async registrarLoginExitoso(ctx: TenantContext, usuarioId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(usuarios)
        .set({
          intentosFallidos: 0,
          bloqueadoHasta: null,
          ultimoAcceso: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(usuarios.colegioId, ctx.colegioId), eq(usuarios.id, usuarioId)));
    });
  }

  /** Crea la sesión de un usuario de colegio (sin IP/UA: R6). */
  async crearSesionUsuario(
    ctx: TenantContext,
    data: {
      usuarioId: string;
      tokenHash: string;
      expiraEn: Date;
      recordar: boolean;
    },
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx.insert(sesiones).values({
        colegioId: ctx.colegioId,
        usuarioId: data.usuarioId,
        tokenHash: data.tokenHash,
        expiraEn: data.expiraEn,
        recordar: data.recordar,
      });
    });
  }

  /** Marca actividad reciente (con throttle — lo decide el llamador). */
  async touchSesion(ctx: TenantContext, sesionId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(sesiones)
        .set({ ultimaActividadEn: new Date() })
        .where(and(eq(sesiones.id, sesionId), eq(sesiones.colegioId, ctx.colegioId)));
    });
  }

  /** Igual que `touchSesion`, pero para una sesión de plataforma (sin colegio). */
  async touchSesionPlataforma(ctx: TenantContext, sesionId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(sesiones)
        .set({ ultimaActividadEn: new Date() })
        .where(and(eq(sesiones.id, sesionId), isNull(sesiones.colegioId)));
    });
  }

  /** Revoca una sesión de colegio (logout). */
  async revocarSesionColegio(ctx: TenantContext, sesionId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(sesiones)
        .set({ revocadaEn: new Date() })
        .where(and(eq(sesiones.id, sesionId), eq(sesiones.colegioId, ctx.colegioId)));
    });
  }

  /**
   * Cambia la contraseña y revoca las demás sesiones en la misma transacción.
   * Si la revocación falla, el cambio de contraseña también se revierte: una
   * sesión robada no puede sobrevivir a un cambio de clave.
   */
  async actualizarPassword(
    ctx: TenantContext,
    usuarioId: string,
    passwordHash: string,
    exceptoSesionId?: string,
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(usuarios)
        .set({ passwordHash, debeCambiarPassword: false, updatedAt: new Date() })
        .where(and(eq(usuarios.colegioId, ctx.colegioId), eq(usuarios.id, usuarioId)));

      await tx
        .update(sesiones)
        .set({ revocadaEn: new Date() })
        .where(
          and(
            eq(sesiones.colegioId, ctx.colegioId),
            eq(sesiones.usuarioId, usuarioId),
            isNull(sesiones.revocadaEn),
            ...(exceptoSesionId !== undefined ? [ne(sesiones.id, exceptoSesionId)] : []),
          ),
        );
    });
  }

  // ------------------------------------------------------------------
  // Nivel plataforma (cross-tenant — contexto con isPlatformAdmin)
  // ------------------------------------------------------------------

  async findPlataformaUsuarioPorUsuario(
    ctx: TenantContext,
    usuario: string,
  ): Promise<PlataformaUsuarioRow | null> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select(PLATAFORMA_COLUMNS)
        .from(plataformaUsuarios)
        .where(sql`lower(${plataformaUsuarios.usuario}) = ${usuario.trim().toLowerCase()}`)
        .limit(1);
      return filas[0] ?? null;
    });
  }

  async findPlataformaUsuarioPorId(
    ctx: TenantContext,
    plataformaUsuarioId: string,
  ): Promise<PlataformaUsuarioRow | null> {
    return this.withTenant(ctx, async (tx) => {
      const filas = await tx
        .select(PLATAFORMA_COLUMNS)
        .from(plataformaUsuarios)
        .where(eq(plataformaUsuarios.id, plataformaUsuarioId))
        .limit(1);
      return filas[0] ?? null;
    });
  }

  /**
   * Cambia la contraseña de plataforma y revoca las demás sesiones en la misma
   * transacción. La sesión actual se conserva para no expulsar al operador.
   */
  async actualizarPasswordPlataforma(
    ctx: TenantContext,
    plataformaUsuarioId: string,
    passwordHash: string,
    exceptoSesionId?: string,
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(plataformaUsuarios)
        .set({ passwordHash, debeCambiarPassword: false, updatedAt: new Date() })
        .where(eq(plataformaUsuarios.id, plataformaUsuarioId));

      await tx
        .update(sesiones)
        .set({ revocadaEn: new Date() })
        .where(
          and(
            eq(sesiones.plataformaUsuarioId, plataformaUsuarioId),
            isNull(sesiones.revocadaEn),
            ...(exceptoSesionId !== undefined ? [ne(sesiones.id, exceptoSesionId)] : []),
          ),
        );
    });
  }

  /** Crea la sesión de un usuario de plataforma (colegio_id NULL; sin IP/UA: R6). */
  async crearSesionPlataforma(
    ctx: TenantContext,
    data: {
      plataformaUsuarioId: string;
      tokenHash: string;
      expiraEn: Date;
    },
  ): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx.insert(sesiones).values({
        colegioId: null,
        plataformaUsuarioId: data.plataformaUsuarioId,
        tokenHash: data.tokenHash,
        expiraEn: data.expiraEn,
      });
    });
  }

  /** Revoca una sesión de plataforma (logout). */
  async revocarSesionPlataforma(ctx: TenantContext, sesionId: string): Promise<void> {
    await this.withTenant(ctx, async (tx) => {
      await tx
        .update(sesiones)
        .set({ revocadaEn: new Date() })
        .where(and(eq(sesiones.id, sesionId), isNull(sesiones.colegioId)));
    });
  }

  /**
   * Borra sesiones que ya no pueden validar: expiradas hace más de `antes` o
   * revocadas hace más de `antes`. Se ejecuta con contexto de plataforma porque
   * la tabla es global; no devuelve datos de usuario.
   */
  async limpiarSesionesAntiguas(antes: Date): Promise<number> {
    return this.withTenant(platformTenantContext(), async (tx) => {
      const filas = await tx
        .delete(sesiones)
        .where(
          or(
            lt(sesiones.expiraEn, antes),
            and(isNotNull(sesiones.revocadaEn), lt(sesiones.revocadaEn, antes)),
          ),
        )
        .returning({ id: sesiones.id });
      return filas.length;
    });
  }
}

/** Convierte un valor `unknown` de la fila cruda de la vista a string|null. */
function nullableString(valor: unknown): string | null {
  return valor === null || valor === undefined ? null : String(valor);
}

/** Convierte un valor `unknown` de la fila cruda a Date. */
function aFecha(valor: unknown): Date {
  return valor instanceof Date ? valor : new Date(String(valor));
}

/** Convierte un valor `unknown` de la fila cruda a Date|null. */
function nullableFecha(valor: unknown): Date | null {
  return valor === null || valor === undefined ? null : aFecha(valor);
}
