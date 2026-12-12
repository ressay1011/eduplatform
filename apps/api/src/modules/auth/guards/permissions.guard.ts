/**
 * PermissionsGuard (GLOBAL) — autorización por permisos (ADR-003) y frontera
 * entre los dos niveles de sesión.
 *
 * Reglas:
 *  - Ruta `@Plataforma()`: solo sesión de plataforma; una de colegio recibe 403.
 *  - Sesión de plataforma: solo pasa por `@Plataforma()` o `@CualquierSesion()`
 *    (auth/me, logout, cambiar-password). En cualquier otra ruta, 403 — así el
 *    sexto módulo de tenant no queda abierto por olvidar su `actor()`.
 *  - Sesión de colegio: `es_admin` pasa siempre; el resto, permiso a permiso.
 */
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCodes } from '@eduplatform/types';
import { apiError } from '../../../shared/api-error';
import { AuditService } from '../../../shared/audit.service';
import { ANY_SESSION_KEY } from '../decorators/any-session.decorator';
import { IS_PLATFORM_ROUTE } from '../decorators/platform-route.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { REQUIRE_PERMISSION_KEY } from '../decorators/require-permission.decorator';
import type { AuthenticatedRequest } from '../auth.types';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const objetivos = [context.getHandler(), context.getClass()];
    // Una ruta pública no pasa por la frontera de sesiones ni por permisos:
    // el login y el contexto de colegio deben seguir funcionando aunque el
    // navegador conserve una cookie de plataforma (p. ej. al volver atrás y
    // entrar con otro tipo de usuario). AuthGuard ya adjuntó `req.auth` si la
    // cookie era válida, pero no debe bloquear aquí.
    const esPublico = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, objetivos) ?? false;
    if (esPublico) return true;

    const esRutaPlataforma =
      this.reflector.getAllAndOverride<boolean>(IS_PLATFORM_ROUTE, objetivos) ?? false;
    const cualquierSesion =
      this.reflector.getAllAndOverride<boolean>(ANY_SESSION_KEY, objetivos) ?? false;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = req.auth;

    if (esRutaPlataforma) {
      if (auth === undefined) {
        throw apiError(ErrorCodes.UNAUTHORIZED, 401, 'Sesión requerida');
      }
      if (auth.tipo !== 'plataforma') {
        throw apiError(ErrorCodes.FORBIDDEN, 403, 'Ruta exclusiva del nivel plataforma');
      }
      return true;
    }

    // El nivel plataforma no entra a rutas de colegio ni por accidente.
    if (auth?.tipo === 'plataforma' && !cualquierSesion) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Las sesiones de plataforma solo acceden a las rutas de la plataforma',
      );
    }

    const requeridos =
      this.reflector.getAllAndOverride<string[]>(REQUIRE_PERMISSION_KEY, objetivos) ?? [];
    if (requeridos.length === 0) return true;

    if (auth === undefined) {
      throw apiError(ErrorCodes.UNAUTHORIZED, 401, 'Sesión requerida');
    }
    if (auth.tipo === 'plataforma') return true; // ruta @CualquierSesion con permiso: no ocurre hoy
    if (auth.esAdmin) return true;

    const faltantes = requeridos.filter((permiso) => !auth.permisos.includes(permiso));
    if (faltantes.length === 0) return true;

    await this.audit.registrar({
      accion: 'PERMISSION_DENIED',
      entidad: 'auth',
      colegioId: auth.colegio.id,
      usuarioId: auth.usuario.id,
      metadata: { motivo: `Permisos faltantes: ${faltantes.join(', ')}` },
    });
    throw apiError(ErrorCodes.FORBIDDEN, 403, 'No tienes permisos para realizar esta acción', {
      requiere: requeridos,
    });
  }
}
