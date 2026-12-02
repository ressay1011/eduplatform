/**
 * AuthContextService — resuelve el contexto de sesión a partir del token
 * crudo de la cookie (o null si la sesión no es válida): valida expiración/
 * revocación, carga usuario + colegio + permisos y actualiza actividad
 * (con throttle). Lo usa el AuthGuard en cada request.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import { platformTenantContext } from '../../shared/platform-context';
import { ACTIVIDAD_THROTTLE_MS, SESION_INACTIVIDAD_MS } from './auth.constants';
import { AuthRepository, type SesionAuthRow } from './auth.repository';
import { normalizarRolPlataforma } from './auth.mapper';
import { SessionTokenService } from './session-token.service';
import type { AuthContext, ColegioAuthContext, PlataformaAuthContext } from './auth.types';

/** Estados del colegio que impiden usar sesiones activas. */
const ESTADOS_SIN_ACCESO = new Set(['SUSPENDIDO', 'PENDIENTE_ELIMINACION']);

@Injectable()
export class AuthContextService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly tokens: SessionTokenService,
  ) {}

  /** Resuelve la sesión del token; null si no es válida (expirada, revocada...). */
  async resolver(token: string): Promise<AuthContext | null> {
    const sesion = await this.repo.findSesionAuth(this.tokens.hash(token));
    if (sesion === null) return null;
    if (sesion.revocadaEn !== null) return null;
    if (sesion.expiraEn.getTime() <= Date.now()) return null;

    // Inactividad: se cierra la sesión y se revoca en BD, para que no quede
    // viva hasta su expiración absoluta. «Mantener sesión» es una decisión
    // explícita: esas sesiones solo mueren por su TTL de 7 días, logout o
    // revocación (p. ej. cambio de contraseña).
    if (
      !sesion.recordar &&
      Date.now() - sesion.ultimaActividadEn.getTime() > SESION_INACTIVIDAD_MS
    ) {
      await this.revocarPorInactividad(sesion);
      return null;
    }

    if (sesion.usuarioId !== null && sesion.colegioId !== null) {
      return this.resolverColegio(sesion, sesion.usuarioId, sesion.colegioId, token);
    }
    if (sesion.plataformaUsuarioId !== null) {
      return this.resolverPlataforma(sesion, sesion.plataformaUsuarioId, token);
    }
    return null;
  }

  /**
   * Revoca una sesión vencida por inactividad. Si el UPDATE falla no se
   * propaga: la sesión ya se rechaza igual con el `return null`.
   */
  private async revocarPorInactividad(sesion: SesionAuthRow): Promise<void> {
    if (sesion.colegioId !== null) {
      await this.repo.revocarSesionColegio(
        { colegioId: sesion.colegioId, isPlatformAdmin: false },
        sesion.id,
      );
      return;
    }
    await this.repo.revocarSesionPlataforma(platformTenantContext(), sesion.id);
  }

  private async resolverColegio(
    sesion: SesionAuthRow,
    usuarioId: string,
    colegioId: string,
    token: string,
  ): Promise<ColegioAuthContext | null> {
    const ctx: TenantContext = { colegioId, isPlatformAdmin: false, userId: usuarioId };

    // Una sola consulta: usuario + colegio + permisos (una transacción).
    const {
      usuario,
      colegio,
      permisos: asignados,
    } = await this.repo.findContextoDeSesion(ctx, usuarioId);
    if (usuario === null || !usuario.activo) return null;
    if (colegio === null || ESTADOS_SIN_ACCESO.has(colegio.estado)) return null;

    const permisos = usuario.esAdmin ? [] : asignados;

    // Actividad reciente (throttle: como máximo un UPDATE por ventana).
    if (Date.now() - sesion.ultimaActividadEn.getTime() > ACTIVIDAD_THROTTLE_MS) {
      await this.repo.touchSesion(ctx, sesion.id);
    }

    return {
      tipo: 'colegio',
      sesionId: sesion.id,
      expiraEn: sesion.expiraEn,
      csrfToken: this.tokens.csrf(token),
      usuario: {
        id: usuario.id,
        colegioId: usuario.colegioId,
        usuario: usuario.usuario,
        emailContacto: usuario.emailContacto,
        nombres: usuario.nombres ?? '',
        apellidos: usuario.apellidos ?? '',
        esAdmin: usuario.esAdmin,
        debeCambiarPassword: usuario.debeCambiarPassword,
        activo: usuario.activo,
      },
      colegio: {
        id: colegio.id,
        nombre: colegio.nombre,
        codigoDane: colegio.codigoDane,
        primaryColor: colegio.primaryColor,
        secondaryColor: colegio.secondaryColor,
        tertiaryColor: colegio.tertiaryColor,
        palette: colegio.palette,
      },
      permisos,
      esAdmin: usuario.esAdmin,
    };
  }

  private async resolverPlataforma(
    sesion: SesionAuthRow,
    plataformaUsuarioId: string,
    token: string,
  ): Promise<PlataformaAuthContext | null> {
    const usuario = await this.repo.findPlataformaUsuarioPorId(
      platformTenantContext(),
      plataformaUsuarioId,
    );
    if (usuario === null || !usuario.activo) return null;
    const rol = normalizarRolPlataforma(usuario.rol);
    if (rol === null) return null;

    // O-01: el camino de colegio refresca actividad; el de plataforma no lo
    // hacía y la sesión moría a los 60 min aunque el operador trabajara.
    if (Date.now() - sesion.ultimaActividadEn.getTime() > ACTIVIDAD_THROTTLE_MS) {
      await this.repo.touchSesionPlataforma(platformTenantContext(), sesion.id);
    }

    return {
      tipo: 'plataforma',
      sesionId: sesion.id,
      expiraEn: sesion.expiraEn,
      csrfToken: this.tokens.csrf(token),
      plataformaUsuario: {
        id: usuario.id,
        usuario: usuario.usuario,
        email: usuario.email,
        nombreCompleto: usuario.nombreCompleto,
        rol,
        debeCambiarPassword: usuario.debeCambiarPassword,
        fotoUrl: usuario.fotoUrl,
      },
    };
  }
}
