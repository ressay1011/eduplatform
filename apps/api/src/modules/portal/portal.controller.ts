/** PortalController — /api/portal (estudiante y acudiente). */
import { Controller, Get, Query } from '@nestjs/common';
import {
  ErrorCodes,
  ResumenPortalQuerySchema,
  type ApiResponse,
  type EstudiantePortal,
  type ResumenPortal,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PortalService, type ActorPortal } from './portal.service';

@Controller('portal')
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  private actor(auth: AuthContext): ActorPortal {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Este módulo es exclusivo de usuarios del colegio');
    }
    return { colegioId: auth.colegio.id, usuarioId: auth.usuario.id };
  }

  @Get('estudiantes')
  @RequirePermission('portal.consultar')
  async estudiantes(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<EstudiantePortal[]>> {
    return { success: true, data: await this.portal.estudiantes(this.actor(auth)) };
  }

  @Get('resumen')
  @RequirePermission('portal.consultar')
  async resumen(
    @CurrentAuth() auth: AuthContext,
    @Query() query: Record<string, unknown>,
  ): Promise<ApiResponse<ResumenPortal>> {
    const filtros = ResumenPortalQuerySchema.parse(query);
    return {
      success: true,
      data: await this.portal.resumen(
        this.actor(auth),
        filtros.estudianteId,
        filtros.periodoId ?? null,
      ),
    };
  }
}
