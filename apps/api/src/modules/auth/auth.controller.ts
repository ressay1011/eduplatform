/**
 * AuthController — capa HTTP del auth (SIN lógica de negocio).
 * Rutas públicas: contexto-colegio, login.
 * Rutas con sesión: logout, me, cambiar-password.
 * Rate limiting: global (100/min por IP) + estricto en los login (120/min).
 */
import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import {
  CambioPasswordSchema,
  CodigoColegioSchema,
  ErrorCodes,
  LoginRequestSchema,
  type ApiResponse,
  type ContextoColegioPublico,
  type LoginResponse,
  type MeResponse,
  type PlataformaLoginResponse,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { env } from '../../config/env';
import type { AuthContext, AuthenticatedRequest, RequestMeta } from './auth.types';
import { SESION_COOKIE, SESION_COOKIE_ES_SEGURA } from './auth.constants';
import { AuthService } from './auth.service';
import { CurrentAuth } from './decorators/current-auth.decorator';
import { AllowPendingPassword } from './decorators/allow-pending-password.decorator';
import { CualquierSesion } from './decorators/any-session.decorator';
import { Public } from './decorators/public.decorator';

const THROTTLE_TTL_MS = 60_000;

/** ETag fuerte del payload (sha256 en base64) para revalidación con 304. */
function calcularEtag(data: ContextoColegioPublico): string {
  return `"${createHash('sha256').update(JSON.stringify(data)).digest('base64')}"`;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Branding público del colegio para la pantalla de login (sin sesión).
   * Respuesta cacheada en memoria (API) + `Cache-Control: no-cache` + ETag:
   * el navegador SIEMPRE revalida y recibe 304 si nada cambió — así un cambio
   * de color/invalidación se ve de inmediato, sin ventanas de 60s de stale.
   */
  @Public()
  @Throttle({ default: { limit: env.THROTTLE_LOGIN_LIMIT, ttl: THROTTLE_TTL_MS } })
  @Get('contexto-colegio')
  async contextoColegio(
    @Query('codigo') codigo: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    // El código es el identificador del colegio.
    if (codigo === undefined) {
      throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'Falta el código del colegio');
    }
    const data = await this.authService.contextoColegio(CodigoColegioSchema.parse(codigo));
    const etag = calcularEtag(data);

    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', etag);

    const ifNoneMatch = req.headers['if-none-match'];
    if (typeof ifNoneMatch === 'string') {
      const etiquetas = ifNoneMatch.split(',').map((v) => v.trim());
      if (etiquetas.includes(etag) || etiquetas.includes('*')) {
        res.status(304).end();
        return;
      }
    }

    const cuerpo: ApiResponse<ContextoColegioPublico> = { success: true, data };
    res.status(200).json(cuerpo);
  }

  /**
   * Login de usuario de colegio. El colegio sale del código que lleva el
   * identificador (`admin@juanaArias`); ya no hay campo `codigo` en el body.
   */
  @Public()
  @Throttle({ default: { limit: env.THROTTLE_LOGIN_LIMIT, ttl: THROTTLE_TTL_MS } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiResponse<LoginResponse | PlataformaLoginResponse>> {
    const dto = LoginRequestSchema.parse(body);
    const { respuesta, token, expira } = await this.authService.login(dto, metaDeRequest(req));
    this.setCookieSesion(res, token, expira);
    return { success: true, data: respuesta };
  }

  /** Cierra la sesión actual (revoca en BD + limpia cookie). */
  @CualquierSesion()
  @AllowPendingPassword()
  @Post('logout')
  @HttpCode(200)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiResponse<{ cerrada: boolean }>> {
    await this.authService.logout(auth, metaDeRequest(req));
    res.clearCookie(SESION_COOKIE, {
      path: '/',
      httpOnly: true,
      secure: SESION_COOKIE_ES_SEGURA,
      sameSite: env.COOKIE_SAMESITE,
    });
    return { success: true, data: { cerrada: true } };
  }

  /** Datos de la sesión activa (usuario, colegio, permisos). */
  @CualquierSesion()
  @AllowPendingPassword()
  @Get('me')
  me(@CurrentAuth() auth: AuthContext): ApiResponse<MeResponse> {
    return { success: true, data: this.authService.me(auth) };
  }

  /** Cambio de contraseña (primer login forzado o cambio normal). */
  @CualquierSesion()
  @AllowPendingPassword()
  @Throttle({
    default: { limit: env.THROTTLE_CAMBIAR_PASSWORD_LIMIT, ttl: THROTTLE_TTL_MS },
  })
  @Post('cambiar-password')
  @HttpCode(200)
  async cambiarPassword(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ actualizada: boolean }>> {
    const dto = CambioPasswordSchema.parse(body);
    await this.authService.cambiarPassword(auth, dto);
    return { success: true, data: { actualizada: true } };
  }

  /** Cookie httpOnly de sesión (secure salvo en desarrollo). */
  private setCookieSesion(res: Response, token: string, expira: Date): void {
    res.cookie(SESION_COOKIE, token, {
      httpOnly: true,
      secure: SESION_COOKIE_ES_SEGURA,
      sameSite: env.COOKIE_SAMESITE,
      path: '/',
      expires: expira,
    });
  }
}

/**
 * Metadatos de la request para auditoría/sesiones.
 * R6: no se leen IP ni user-agent; el resto de campos del audit ya identifica
 * el incidente. El objeto vacío mantiene las firmas sin recolectar PII.
 */
function metaDeRequest(_req: AuthenticatedRequest): RequestMeta {
  return {};
}
