/**
 * Tipos del contexto de autenticación de la request.
 * Lo puebla AuthGuard y lo consumen TenantGuard, PermissionsGuard y los
 * controllers (vía `@CurrentAuth()`).
 */
import type { Request } from 'express';
import type { ContextoColegioPublico, PaletaColegio, RolPlataforma } from '@eduplatform/types';

/**
 * Contexto público que se guarda en el caché del login. El colegio se identifica
 * por su código (`ContextoColegioPublico.codigo`).
 */
export type ContextoPublicoConSede = ContextoColegioPublico;

/** Datos del usuario de colegio disponibles con la sesión (sin passwordHash). */
export interface UsuarioColegioAuth {
  readonly id: string;
  readonly colegioId: string;
  readonly usuario: string;
  readonly emailContacto: string | null;
  readonly nombres: string;
  readonly apellidos: string;
  readonly esAdmin: boolean;
  readonly debeCambiarPassword: boolean;
  readonly activo: boolean;
}

/** Datos del colegio de la sesión. */
export interface ColegioAuth {
  readonly id: string;
  readonly nombre: string;
  readonly codigoDane: string | null;
  readonly primaryColor: string | null;
  readonly secondaryColor: string | null;
  readonly tertiaryColor: string | null;
  readonly palette: PaletaColegio | null;
}

/** Sesión de un usuario de colegio (tenant-scoped). */
export interface ColegioAuthContext {
  readonly tipo: 'colegio';
  readonly sesionId: string;
  readonly expiraEn: Date;
  /** Token CSRF derivado de la sesión; viaja en `/me` y se exige al mutar. */
  readonly csrfToken: string;
  readonly usuario: UsuarioColegioAuth;
  readonly colegio: ColegioAuth;
  /** Códigos `modulo.accion` asignados (vacío si esAdmin — ver flag). */
  readonly permisos: readonly string[];
  readonly esAdmin: boolean;
}

/** Sesión de un usuario del nivel plataforma (equipo SaaS). */
export interface PlataformaAuthContext {
  readonly tipo: 'plataforma';
  readonly sesionId: string;
  readonly expiraEn: Date;
  /** Token CSRF derivado de la sesión; viaja en `/me` y se exige al mutar. */
  readonly csrfToken: string;
  readonly plataformaUsuario: {
    readonly id: string;
    readonly usuario: string;
    readonly email: string;
    readonly nombreCompleto: string;
    readonly rol: RolPlataforma;
    readonly debeCambiarPassword: boolean;
    readonly fotoUrl: string | null;
  };
}

export type AuthContext = ColegioAuthContext | PlataformaAuthContext;

/** Request con el contexto de auth adjunto y cookies parseadas. */
export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

/**
 * Metadatos de la request para auditoría y sesiones.
 *
 * R6: no se recogen IP ni user-agent. Son datos personales y no aportan a la
 * investigación de incidentes: la acción, la entidad, el usuario, el colegio y
 * la fecha bastan. El tipo queda vacío a propósito para que no se reintroduzcan
 * por accidente.
 */
export type RequestMeta = Record<string, never>;
