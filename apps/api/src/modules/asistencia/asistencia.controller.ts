/** AsistenciaController — /api/asistencia. */
import { Body, Controller, Get, HttpCode, Put, Query } from '@nestjs/common';
import {
  ConsultarAsistenciaSchema,
  ErrorCodes,
  GuardarAsistenciaSchema,
  type ApiResponse,
  type PlanillaAsistencia,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { AsistenciaService, type ActorAsistencia } from './asistencia.service';

@Controller('asistencia')
export class AsistenciaController {
  constructor(private readonly asistencia: AsistenciaService) {}

  private actor(auth: AuthContext): ActorAsistencia {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Este módulo es exclusivo de usuarios del colegio');
    }
    return {
      colegioId: auth.colegio.id,
      usuarioId: auth.usuario.id,
      puedeVerTodos: auth.esAdmin || auth.permisos.includes('calificaciones.ver_todas'),
    };
  }

  @Get()
  @RequirePermission('asistencia.ver')
  async consultar(
    @CurrentAuth() auth: AuthContext,
    @Query() query: Record<string, unknown>,
  ): Promise<ApiResponse<PlanillaAsistencia>> {
    const filtros = ConsultarAsistenciaSchema.parse(query);
    return { success: true, data: await this.asistencia.consultar(this.actor(auth), filtros) };
  }

  @Put()
  @HttpCode(200)
  @RequirePermission('asistencia.registrar')
  async guardar(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ guardadas: number }>> {
    const datos = GuardarAsistenciaSchema.parse(body);
    return { success: true, data: await this.asistencia.guardar(this.actor(auth), datos) };
  }
}
