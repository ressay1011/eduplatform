/**
 * AcadémicoController — /api/academico.
 * El panorama es para administración; las escrituras usan el permiso del
 * catálogo que corresponde a cada catálogo (áreas, grupos, cargas, etc.).
 */
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ActualizarPeriodoSchema,
  CrearAnioSchema,
  CrearAreaSchema,
  CrearAsignaturaSchema,
  CrearAulaSchema,
  CrearBloqueSchema,
  CrearCargaSchema,
  CrearGrupoSchema,
  CrearPeriodoSchema,
  ErrorCodes,
  type ApiResponse,
  type PanoramaAcademico,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { AcademicoService, type ActorAcademico } from './academico.service';

@Controller('academico')
export class AcademicoController {
  constructor(private readonly academico: AcademicoService) {}

  private actor(auth: AuthContext): ActorAcademico {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Este módulo es exclusivo de usuarios del colegio');
    }
    return { colegioId: auth.colegio.id, usuarioId: auth.usuario.id };
  }

  @Get('panorama')
  @RequirePermission('configuracion.ver')
  async panorama(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<PanoramaAcademico>> {
    return { success: true, data: await this.academico.panorama(this.actor(auth)) };
  }

  /** Estructura de lectura para docentes, coordinación y secretaría. */
  @Get('estructura')
  @RequirePermission('horarios.ver')
  async estructura(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<PanoramaAcademico>> {
    return { success: true, data: await this.academico.panorama(this.actor(auth)) };
  }

  @Post('anios')
  @HttpCode(201)
  @RequirePermission('anios.administrar')
  async crearAnio(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearAnioSchema.parse(body);
    return { success: true, data: await this.academico.crearAnio(this.actor(auth), dto) };
  }

  @Post('anios/:id/activar')
  @HttpCode(200)
  @RequirePermission('anios.administrar')
  async activarAnio(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return { success: true, data: await this.academico.activarAnio(this.actor(auth), id) };
  }

  @Post('periodos')
  @HttpCode(201)
  @RequirePermission('anios.administrar')
  async crearPeriodo(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearPeriodoSchema.parse(body);
    return { success: true, data: await this.academico.crearPeriodo(this.actor(auth), dto) };
  }

  @Patch('periodos/:id')
  @RequirePermission('anios.administrar')
  async actualizarPeriodo(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = ActualizarPeriodoSchema.parse(body);
    return {
      success: true,
      data: await this.academico.actualizarPeriodo(this.actor(auth), id, dto),
    };
  }

  @Delete('grupos/:id')
  @RequirePermission('grupos.administrar')
  async eliminarGrupo(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return { success: true, data: await this.academico.eliminarGrupo(this.actor(auth), id) };
  }

  @Delete('cargas/:id')
  @RequirePermission('cargas.administrar')
  async eliminarCarga(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return { success: true, data: await this.academico.eliminarCarga(this.actor(auth), id) };
  }

  @Delete('areas/:id')
  @RequirePermission('areas.administrar')
  async eliminarArea(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return { success: true, data: await this.academico.eliminarArea(this.actor(auth), id) };
  }

  @Delete('asignaturas/:id')
  @RequirePermission('asignaturas.administrar')
  async eliminarAsignatura(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return {
      success: true,
      data: await this.academico.eliminarAsignatura(this.actor(auth), id),
    };
  }

  @Delete('aulas/:id')
  @RequirePermission('aulas.administrar')
  async eliminarAula(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return { success: true, data: await this.academico.eliminarAula(this.actor(auth), id) };
  }

  @Delete('bloques/:id')
  @RequirePermission('horarios.editar')
  async eliminarBloque(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return { success: true, data: await this.academico.eliminarBloque(this.actor(auth), id) };
  }

  @Post('areas')
  @HttpCode(201)
  @RequirePermission('areas.administrar')
  async crearArea(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearAreaSchema.parse(body);
    return { success: true, data: await this.academico.crearArea(this.actor(auth), dto) };
  }

  @Post('asignaturas')
  @HttpCode(201)
  @RequirePermission('asignaturas.administrar')
  async crearAsignatura(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearAsignaturaSchema.parse(body);
    return { success: true, data: await this.academico.crearAsignatura(this.actor(auth), dto) };
  }

  @Post('grupos')
  @HttpCode(201)
  @RequirePermission('grupos.administrar')
  async crearGrupo(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearGrupoSchema.parse(body);
    return { success: true, data: await this.academico.crearGrupo(this.actor(auth), dto) };
  }

  @Post('cargas')
  @HttpCode(201)
  @RequirePermission('cargas.administrar')
  async crearCarga(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearCargaSchema.parse(body);
    return { success: true, data: await this.academico.crearCarga(this.actor(auth), dto) };
  }

  @Post('aulas')
  @HttpCode(201)
  @RequirePermission('aulas.administrar')
  async crearAula(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearAulaSchema.parse(body);
    return { success: true, data: await this.academico.crearAula(this.actor(auth), dto) };
  }

  @Post('bloques')
  @HttpCode(201)
  @RequirePermission('horarios.editar')
  async crearBloque(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearBloqueSchema.parse(body);
    return { success: true, data: await this.academico.crearBloque(this.actor(auth), dto) };
  }
}
