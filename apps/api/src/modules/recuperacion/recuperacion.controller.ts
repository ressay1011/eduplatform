/**
 * Rutas de recuperación de contraseña.
 *
 * Público: solo encola la intención; no revela si la cuenta existe y no
 * restablece nada. Admin: lista las tareas y reutiliza el reset existente.
 */
import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  ErrorCodes,
  SolicitudRecuperacionSchema,
  type ApiResponse,
  RestablecerConTokenSchema,
  type PasswordRestablecida,
  type PasswordRestablecidaPorToken,
  type SolicitudRecuperacionCreada,
  type SolicitudRecuperacionListado,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { env } from '../../config/env';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { RecuperacionService, type ActorRecuperacion } from './recuperacion.service';

/** Ruta pública desde el modal del login. */
@Controller('auth')
export class SolicitudRecuperacionPublicaController {
  constructor(private readonly recuperacion: RecuperacionService) {}

  @Public()
  @Throttle({ default: { limit: env.THROTTLE_RECUPERACION_LIMIT, ttl: 60_000 } })
  @Post('solicitud-recuperacion')
  @HttpCode(202)
  async crear(@Body() body: unknown): Promise<ApiResponse<SolicitudRecuperacionCreada>> {
    const dto = SolicitudRecuperacionSchema.parse(body);
    return { success: true, data: await this.recuperacion.crear(dto) };
  }

  /** Canje del enlace mágico: público, sin sesión, un solo uso. */
  @Public()
  @Throttle({ default: { limit: env.THROTTLE_LOGIN_LIMIT, ttl: 60_000 } })
  @Post('recuperar-password')
  @HttpCode(200)
  async restablecerConToken(
    @Body() body: unknown,
  ): Promise<ApiResponse<PasswordRestablecidaPorToken>> {
    const dto = RestablecerConTokenSchema.parse(body);
    return { success: true, data: await this.recuperacion.restablecerConToken(dto) };
  }
}

/** Rutas autenticadas: solo el admin del colegio. */
@Controller('recuperacion')
export class RecuperacionAdminController {
  constructor(private readonly recuperacion: RecuperacionService) {}

  private actor(auth: AuthContext): ActorRecuperacion {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Este módulo es exclusivo del colegio');
    }
    return {
      colegioId: auth.colegio.id,
      usuarioId: auth.usuario.id,
      esAdmin: auth.esAdmin,
    };
  }

  private idValido(id: string): string {
    return z.uuid('Identificador inválido').parse(id);
  }

  @Get('solicitudes')
  @RequirePermission('usuarios.editar')
  async listar(
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<SolicitudRecuperacionListado[]>> {
    return { success: true, data: await this.recuperacion.listar(this.actor(auth)) };
  }

  @Post('solicitudes/:id/restablecer')
  @HttpCode(200)
  @RequirePermission('usuarios.editar')
  async restablecer(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<PasswordRestablecida>> {
    const data = await this.recuperacion.restablecer(this.actor(auth), this.idValido(id));
    return { success: true, data };
  }

  @Delete('solicitudes/:id')
  @RequirePermission('usuarios.editar')
  async descartar(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return {
      success: true,
      data: await this.recuperacion.descartar(this.actor(auth), this.idValido(id)),
    };
  }
}
