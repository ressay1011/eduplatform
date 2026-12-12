/**
 * HorariosController — /api/horarios.
 * Ver exige `horarios.ver`; asignar/eliminar exige `horarios.editar`.
 */
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  CrearHorarioSchema,
  ErrorCodes,
  ListarHorariosQuerySchema,
  type ApiResponse,
  type HorarioAcademico,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { HorariosService, type ActorHorarios } from './horarios.service';

@Controller('horarios')
export class HorariosController {
  constructor(private readonly horarios: HorariosService) {}

  private actor(auth: AuthContext): ActorHorarios {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Este módulo es exclusivo de usuarios del colegio');
    }
    return { colegioId: auth.colegio.id, usuarioId: auth.usuario.id };
  }

  @Get()
  @RequirePermission('horarios.ver')
  async listar(
    @CurrentAuth() auth: AuthContext,
    @Query() query: Record<string, unknown>,
  ): Promise<ApiResponse<HorarioAcademico[]>> {
    const filtros = ListarHorariosQuerySchema.parse(query);
    return { success: true, data: await this.horarios.listar(this.actor(auth), filtros) };
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('horarios.editar')
  async crear(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearHorarioSchema.parse(body);
    return { success: true, data: await this.horarios.crear(this.actor(auth), dto) };
  }

  @Delete(':id')
  @RequirePermission('horarios.editar')
  async eliminar(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return { success: true, data: await this.horarios.eliminar(this.actor(auth), id) };
  }
}
