/**
 * DocumentosController — /api/documentos.
 * La verificación por código es pública: el código es aleatorio y la respuesta
 * solo confirma la existencia del certificado, sin listar datos del colegio.
 */
import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  AnularCertificadoSchema,
  CodigoVerificacionSchema,
  CrearPlantillaSchema,
  EmitirCertificadoSchema,
  ErrorCodes,
  ListarCertificadosQuerySchema,
  type ApiResponse,
  type CertificadoDetalle,
  type CertificadoEmitido,
  type CertificadoVerificacion,
  type PlantillaDocumento,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { DocumentosService, type ActorDocumentos } from './documentos.service';

@Controller('documentos')
export class DocumentosController {
  constructor(private readonly documentos: DocumentosService) {}

  /** S16 del informe: un id que no es UUID debe dar 400, no un 500 de Postgres. */
  private idValido(id: string): string {
    return z.uuid('Identificador inválido').parse(id);
  }

  private actor(auth: AuthContext): ActorDocumentos {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Este módulo es exclusivo de usuarios del colegio');
    }
    return { colegioId: auth.colegio.id, usuarioId: auth.usuario.id };
  }

  @Get('plantillas')
  @RequirePermission('documentos.generar')
  async plantillas(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<PlantillaDocumento[]>> {
    return { success: true, data: await this.documentos.plantillas(this.actor(auth)) };
  }

  @Post('plantillas')
  @HttpCode(201)
  @RequirePermission('configuracion.editar')
  async crearPlantilla(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string }>> {
    const dto = CrearPlantillaSchema.parse(body);
    return { success: true, data: await this.documentos.crearPlantilla(this.actor(auth), dto) };
  }

  @Post('certificados')
  @HttpCode(201)
  @RequirePermission('documentos.generar')
  async emitir(
    @CurrentAuth() auth: AuthContext,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string; codigoVerificacion: string; consecutivo: string }>> {
    const dto = EmitirCertificadoSchema.parse(body);
    return { success: true, data: await this.documentos.emitir(this.actor(auth), dto) };
  }

  @Get('certificados')
  @RequirePermission('documentos.ver_historial')
  async listar(
    @CurrentAuth() auth: AuthContext,
    @Query() query: Record<string, unknown>,
  ): Promise<ApiResponse<CertificadoEmitido[]>> {
    const filtros = ListarCertificadosQuerySchema.parse(query);
    return { success: true, data: await this.documentos.listar(this.actor(auth), filtros) };
  }

  @Get('certificados/:id')
  @RequirePermission('documentos.ver_historial')
  async detalle(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiResponse<CertificadoDetalle>> {
    return {
      success: true,
      data: await this.documentos.detalle(this.actor(auth), this.idValido(id)),
    };
  }

  @Post('certificados/:id/anular')
  @HttpCode(200)
  @RequirePermission('documentos.anular')
  async anular(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<ApiResponse<{ id: string; estado: 'ANULADO' }>> {
    const dto = AnularCertificadoSchema.parse(body);
    return {
      success: true,
      data: await this.documentos.anular(this.actor(auth), this.idValido(id), dto),
    };
  }

  @Get('verificar/:codigo')
  @Public()
  async verificar(@Param('codigo') codigo: string): Promise<ApiResponse<CertificadoVerificacion>> {
    const codigoValido = CodigoVerificacionSchema.parse(codigo);
    const fila = await this.documentos.verificar(codigoValido);
    if (fila === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Certificado no encontrado');
    return { success: true, data: fila };
  }
}
