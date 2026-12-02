/**
 * Conversiones fila/contexto → contrato de API del módulo auth.
 * (AGENTS.md §2.1: conversiones van a un mapper, no al service.)
 */
import type { ColegioSesion, LoginResponse, MeResponse, UsuarioSesion } from '@eduplatform/types';
import { RolPlataforma, paletaDelColegio } from '@eduplatform/types';
import type { PaletaColegio } from '@eduplatform/types';
import type { AuthContext } from './auth.types';
import type { ColegioAuthRow, UsuarioAuthRow } from './auth.repository';

/** Subconjunto estructural compartido entre filas de BD y contexto de sesión. */
export interface UsuarioSesionFuente {
  readonly id: string;
  readonly usuario: string;
  readonly emailContacto: string | null;
  readonly nombres: string | null;
  readonly apellidos: string | null;
  readonly esAdmin: boolean;
  readonly debeCambiarPassword: boolean;
}

/** Subconjunto estructural del colegio para la sesión. */
export interface ColegioSesionFuente {
  readonly id: string;
  readonly nombre: string;
  readonly codigoDane: string | null;
  readonly primaryColor: string | null;
  readonly secondaryColor?: string | null;
  readonly tertiaryColor?: string | null;
  readonly palette?: PaletaColegio | null;
}

export function toUsuarioSesion(usuario: UsuarioSesionFuente): UsuarioSesion {
  return {
    id: usuario.id,
    usuario: usuario.usuario,
    emailContacto: usuario.emailContacto ?? null,
    nombres: usuario.nombres ?? '',
    apellidos: usuario.apellidos ?? '',
    esAdmin: usuario.esAdmin,
    debeCambiarPassword: usuario.debeCambiarPassword,
  };
}

export function toColegioSesion(colegio: ColegioSesionFuente): ColegioSesion {
  return {
    id: colegio.id,
    nombre: colegio.nombre,
    codigoDane: colegio.codigoDane ?? '',
    primaryColor: colegio.primaryColor,
    secondaryColor: colegio.secondaryColor ?? null,
    tertiaryColor: colegio.tertiaryColor ?? null,
    palette: paletaDelColegio(colegio),
  };
}

export function toLoginResponse(
  usuario: UsuarioAuthRow,
  colegio: ColegioAuthRow,
  csrfToken: string,
): LoginResponse {
  return {
    tipo: 'colegio',
    usuario: toUsuarioSesion(usuario),
    colegio: toColegioSesion(colegio),
    csrfToken,
  };
}

/** Normaliza el rol crudo de BD; `null` si no es un rol de plataforma válido. */
export function normalizarRolPlataforma(rol: string): RolPlataforma | null {
  return rol === RolPlataforma.SUPER_ADMIN ? RolPlataforma.SUPER_ADMIN : null;
}

export function toMeResponse(auth: AuthContext): MeResponse {
  if (auth.tipo === 'plataforma') {
    return {
      tipo: 'plataforma',
      plataformaUsuario: {
        id: auth.plataformaUsuario.id,
        usuario: auth.plataformaUsuario.usuario,
        email: auth.plataformaUsuario.email,
        nombreCompleto: auth.plataformaUsuario.nombreCompleto,
        rol: auth.plataformaUsuario.rol,
        debeCambiarPassword: auth.plataformaUsuario.debeCambiarPassword,
        fotoUrl: auth.plataformaUsuario.fotoUrl,
      },
      csrfToken: auth.csrfToken,
    };
  }
  return {
    tipo: 'colegio',
    usuario: toUsuarioSesion(auth.usuario),
    colegio: toColegioSesion(auth.colegio),
    permisos: [...auth.permisos],
    esAdmin: auth.esAdmin,
    csrfToken: auth.csrfToken,
  };
}
