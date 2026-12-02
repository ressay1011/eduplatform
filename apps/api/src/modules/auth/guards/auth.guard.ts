/**
 * AuthGuard (GLOBAL) — valida la cookie de sesión y puebla `req.auth`.
 * Los endpoints con @Public() no exigen sesión (si traen una cookie válida,
 * se adjunta el contexto igual).
 */
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { CSRF_HEADER, ErrorCodes } from '@eduplatform/types';
import { apiError } from '../../../shared/api-error';
import { esMetodoQueMuta, validarFormaDePeticion } from '../../../shared/request-shape';
import { AuthContextService } from '../auth-context.service';
import { SESION_COOKIE } from '../auth.constants';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ALLOW_PENDING_PASSWORD_KEY } from '../decorators/allow-pending-password.decorator';
import type { AuthenticatedRequest } from '../auth.types';
import { SessionTokenService } from '../session-token.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authContext: AuthContextService,
    private readonly tokens: SessionTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();

    // Capa 1: content-type JSON y origen permitido para todo lo que muta,
    // incluso el login público (si no, un formulario cross-site puede iniciar
    // sesión en el navegador de la víctima).
    validarFormaDePeticion(req);

    const esPublico =
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    const token = leerCookie(req, SESION_COOKIE);
    if (token === undefined) {
      if (esPublico) return true;
      throw apiError(ErrorCodes.UNAUTHORIZED, 401, 'Sesión requerida');
    }

    const auth = await this.authContext.resolver(token);
    if (auth === null) {
      if (esPublico) return true;
      throw apiError(ErrorCodes.UNAUTHORIZED, 401, 'Sesión inválida o expirada');
    }

    req.auth = auth;

    // Capa 2: token CSRF ligado a la sesión. El login público queda exento
    // (no hay sesión que proteger) y los GET/HEAD/OPTIONS no cambian estado.
    if (
      !esPublico &&
      esMetodoQueMuta(req.method) &&
      csrfObligatorio() &&
      !tokenCsrfValido(this.tokens, auth.csrfToken, req.headers[CSRF_HEADER])
    ) {
      throw apiError(
        ErrorCodes.CSRF_INVALID,
        403,
        'Token CSRF inválido o ausente. Recarga la sesión e intenta de nuevo.',
      );
    }

    // Contraseña inicial sin cambiar: la conoce quien creó la cuenta, así que
    // hasta que el dueño la reemplace solo puede consultar su sesión, cerrarla
    // o cambiarla. El frontend ya redirige a /cambiar-password, pero la API no
    // lo hacía cumplir y bastaba llamarla directamente.
    const permiteCambioPendiente =
      this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;
    if (
      !esPublico &&
      !permiteCambioPendiente &&
      ((auth.tipo === 'colegio' && auth.usuario.debeCambiarPassword) ||
        (auth.tipo === 'plataforma' && auth.plataformaUsuario.debeCambiarPassword))
    ) {
      throw apiError(
        ErrorCodes.PASSWORD_CHANGE_REQUIRED,
        403,
        'Debes cambiar tu contraseña antes de continuar',
      );
    }

    return true;
  }
}

/**
 * La suite funcional de la API corre sin token para no reescribir cada mutación
 * existente; `src/modules/auth/__tests__/csrf.e2e.spec.ts` enciende
 * `CSRF_ENFORCE=true` y cubre el guard completo. Producción y desarrollo
 * siempre lo exigen: el bypass solo existe con NODE_ENV=test y la escotilla
 * explícita.
 */
function csrfObligatorio(): boolean {
  return process.env['CSRF_ENFORCE'] === 'true' || process.env['NODE_ENV'] !== 'test';
}

function tokenCsrfValido(
  tokens: SessionTokenService,
  esperado: string,
  recibido: string | string[] | undefined,
): boolean {
  return typeof recibido === 'string' && tokens.csrfValido(esperado, recibido);
}

/**
 * Lee una cookie string del request. Se usa Reflect.get porque
 * @types/cookie-parser tipa `req.cookies` como `any` — aquí se estrecha a
 * `unknown` sin assertions.
 */
function leerCookie(req: Request, nombre: string): string | undefined {
  const cookies: unknown = Reflect.get(req, 'cookies');
  if (typeof cookies !== 'object' || cookies === null) return undefined;
  const valor: unknown = Reflect.get(cookies, nombre);
  return typeof valor === 'string' ? valor : undefined;
}
