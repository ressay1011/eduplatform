/**
 * CalificacionesController — /api/calificaciones.
 * El docente ve sus cargas; coordinación/admin consulta notas cerradas.
 */
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ActualizarEvaluacionSchema,
  CerrarPeriodoSchema,
  ReabrirPeriodoSchema,
  ConsultaNotasQuerySchema,
  CrearEvaluacionSchema,
  ErrorCodes,
  GuardarNotasSchema,
  type ApiResponse,
  type CargaAcademica,
  type NotaConsulta,
  type PeriodoAcademico,
  type PlanillaCalificacion,
  type ResultadoCierre,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import type { AuthContext, ColegioAuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { CalificacionesService, type ActorCalificaciones } from './calificaciones.service';

@Controller('calificaciones')
export class CalificacionesController {
  constructor(private readonly calificaciones: CalificacionesService) {}

  private actor(auth: AuthContext): ActorCalificaciones {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Este módulo es exclusivo de usuarios del colegio');
    }
    const colegio = auth as ColegioAuthContext;
    return {
      colegioId: colegio.colegio.id,
      usuarioId: colegio.usuario.id,
      esAdmin: colegio.esAdmin,
      puedeVerTodas: colegio.permisos.includes('calificaciones.ver_todas'),
    };
  }

  @Get('cargas')
  @RequirePermission('calificaciones.ver_propias')
  async cargas(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<CargaAcademica[]>> {
    return { success: true, data: await this.calificaciones.cargas(this.actor(auth)) };
  }

  @Get('cargas/:id/periodos')
  @RequirePermission('calificaciones.ver_propias')
  async periodos(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<PeriodoAcademico[]>> {
    const cargas = await this.calificaciones.cargas(this.actor(auth));
    const carga = cargas.find((fila) => fila.id === id);
    if (carga === undefined) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Carga no encontrada');
    return {
      success: true,
      data: await this.calificaciones.periodos(this.actor(auth), carga.anioLectivoId),
    };
  }

  @Get('cargas/:id/planilla')
  @RequirePermission('calificaciones.ver_propias')
  async planilla(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Query('periodoId') periodoId: string | undefined,
  ): Promise<ApiResponse<PlanillaCalificacion>> {
    if (periodoId === undefined) {
      throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'Falta periodoId');
    }
    return {
      success: true,
      data: await this.calificaciones.planilla(this.actor(auth), id, periodoId),
    };
  }

  @Post('cargas/:id/evaluaciones')
  @HttpCode(201)
  @RequirePermission('calificaciones.editar')
  async crearEvaluacion(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearEvaluacionSchema.parse(body);
    return {
      success: true,
      data: await this.calificaciones.crearEvaluacion(this.actor(auth), id, dto),
    };
  }

  @Patch('evaluaciones/:id')
  @RequirePermission('calificaciones.editar')
  async actualizarEvaluacion(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = ActualizarEvaluacionSchema.parse(body);
    return {
      success: true,
      data: await this.calificaciones.actualizarEvaluacion(this.actor(auth), id, dto),
    };
  }

  @Delete('evaluaciones/:id')
  @RequirePermission('calificaciones.editar')
  async eliminarEvaluacion(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<{ id: string }>> {
    return {
      success: true,
      data: await this.calificaciones.eliminarEvaluacion(this.actor(auth), id),
    };
  }

  @Put('cargas/:id/notas')
  @RequirePermission('calificaciones.editar')
  async guardarNotas(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ guardadas: number }>> {
    const dto = GuardarNotasSchema.parse(body);
    return {
      success: true,
      data: await this.calificaciones.guardarNotas(this.actor(auth), id, dto),
    };
  }

  @Get('consulta')
  @RequirePermission('calificaciones.ver_todas')
  async consulta(
    @CurrentAuth() auth: AuthContext,
    @Query() query: Record<string, unknown>,
  ): Promise<ApiResponse<NotaConsulta[]>> {
    const filtros = ConsultaNotasQuerySchema.parse(query);
    return { success: true, data: await this.calificaciones.consulta(this.actor(auth), filtros) };
  }

  @Post('reabrir')
  @HttpCode(200)
  @RequirePermission('calificaciones.cerrar_anticipado')
  async reabrir(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = ReabrirPeriodoSchema.parse(body);
    return {
      success: true,
      data: await this.calificaciones.reabrirPeriodo(this.actor(auth), dto.periodoId),
    };
  }

  @Post('cierre')
  @HttpCode(200)
  @RequirePermission('calificaciones.cerrar_anticipado')
  async cerrar(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<ResultadoCierre>> {
    const dto = CerrarPeriodoSchema.parse(body);
    return {
      success: true,
      data: await this.calificaciones.cerrarPeriodo(this.actor(auth), dto.periodoId, dto.grupoId),
    };
  }
}
