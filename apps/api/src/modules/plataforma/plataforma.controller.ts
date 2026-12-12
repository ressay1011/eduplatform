/**
 * PlataformaController — API de la consola mínima del SUPER_ADMIN.
 *
 * Doce rutas: listar, crear colegio+admin, reset, desbloquear al admin, cola
 * de recuperación de admin, baja del colegio (30 días de gracia), restaurar,
 * exportar datos, purga manual, perfil y estado. El admin no se crea,
 * reemplaza ni elimina desde otra ruta: un colegio conserva siempre su cuenta.
 * Todo lo demás de la API es de colegio y el guard rechaza una sesión
 * de plataforma. Nada de personas, estudiantes ni matrículas.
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
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import {
  ActualizarPerfilPlataformaSchema,
  CambiarEstadoColegioSchema,
  CrearColegioPlataformaSchema,
  ErrorCodes,
  type ApiResponse,
  type CambiarEstadoColegio,
  type ColegioCreadoPlataforma,
  type CrearColegioPlataforma,
  type DesbloqueoAdminPlataforma,
  type EliminarColegioPlataforma,
  type ExportacionColegio,
  type PerfilPlataformaActualizado,
  type PurgaColegiosPlataforma,
  type RestaurarColegioPlataforma,
  type ListaColegiosPlataforma,
  type PasswordTemporalPlataforma,
  type SolicitudRecuperacionAdminPlataforma,
} from '@eduplatform/types';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { Plataforma } from '../auth/decorators/platform-route.decorator';
import { apiError } from '../../shared/api-error';
import { PlataformaService } from './plataforma.service';

/** Email del SUPER_ADMIN autenticado, para dejarlo en el motivo de auditoría. */
function actorDe(auth: AuthContext): string {
  if (auth.tipo !== 'plataforma') {
    throw apiError(ErrorCodes.FORBIDDEN, 403, 'Ruta exclusiva del nivel plataforma');
  }
  return auth.plataformaUsuario.email;
}

@Controller('plataforma')
@Plataforma()
export class PlataformaController {
  constructor(private readonly service: PlataformaService) {}

  @Get('colegios')
  async listar(): Promise<ApiResponse<ListaColegiosPlataforma>> {
    return { success: true, data: await this.service.listar() };
  }

  @Get('recuperaciones')
  async listarRecuperaciones(): Promise<ApiResponse<SolicitudRecuperacionAdminPlataforma[]>> {
    return { success: true, data: await this.service.listarRecuperacionesAdmin() };
  }

  @Post('recuperaciones/:id/restablecer')
  @HttpCode(200)
  async restablecerRecuperacion(
    @Param('id') id: string,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<PasswordTemporalPlataforma>> {
    const solicitudId = z.uuid('Identificador inválido').parse(id);
    const plataformaId = auth.tipo === 'plataforma' ? auth.plataformaUsuario.id : '';
    if (plataformaId === '') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Ruta exclusiva del nivel plataforma');
    }
    return {
      success: true,
      data: await this.service.restablecerRecuperacionAdmin(
        solicitudId,
        actorDe(auth),
        plataformaId,
      ),
    };
  }

  @Patch('perfil')
  async actualizarPerfil(
    @Body() body: unknown,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<PerfilPlataformaActualizado>> {
    const datos = ActualizarPerfilPlataformaSchema.parse(body);
    return { success: true, data: await this.service.actualizarPerfil(auth, datos) };
  }

  @Post('colegios')
  @HttpCode(201)
  async crear(
    @Body() body: unknown,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<ColegioCreadoPlataforma>> {
    const datos: CrearColegioPlataforma = CrearColegioPlataformaSchema.parse(body);
    const data = await this.service.crear(CrearColegioPlataformaSchema.parse(datos), actorDe(auth));
    return { success: true, data };
  }

  @Patch('colegios/:id/estado')
  async cambiarEstado(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<ColegioCreadoPlataforma['colegio']>> {
    const colegioId = z.uuid('Identificador inválido').parse(id);
    const datos: CambiarEstadoColegio = CambiarEstadoColegioSchema.parse(body);
    const data = await this.service.cambiarEstado(colegioId, datos, actorDe(auth));
    return { success: true, data };
  }

  @Post('colegios/:id/admin/reset-password')
  @HttpCode(200)
  async resetAdminPassword(
    @Param('id') id: string,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<PasswordTemporalPlataforma>> {
    const colegioId = z.uuid('Identificador inválido').parse(id);
    const data = await this.service.resetAdminPassword(colegioId, actorDe(auth));
    return { success: true, data };
  }

  @Post('colegios/:id/admin/desbloquear')
  @HttpCode(200)
  async desbloquearAdmin(
    @Param('id') id: string,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<DesbloqueoAdminPlataforma>> {
    const colegioId = z.uuid('Identificador inválido').parse(id);
    const data = await this.service.desbloquearAdmin(colegioId, actorDe(auth));
    return { success: true, data };
  }

  @Delete('colegios/:id')
  @HttpCode(200)
  async eliminarColegio(
    @Param('id') id: string,
    @Query('confirmar') confirmar: string | undefined,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<EliminarColegioPlataforma>> {
    const colegioId = z.uuid('Identificador inválido').parse(id);
    const codigo = z
      .string()
      .min(1, 'Escribe el código del colegio para confirmar')
      .parse(confirmar);
    const data = await this.service.solicitarEliminacion(colegioId, codigo, actorDe(auth));
    return { success: true, data };
  }

  @Post('colegios/:id/restaurar')
  @HttpCode(200)
  async restaurarColegio(
    @Param('id') id: string,
    @CurrentAuth() auth: AuthContext,
  ): Promise<ApiResponse<RestaurarColegioPlataforma>> {
    const colegioId = z.uuid('Identificador inválido').parse(id);
    const data = await this.service.restaurarColegio(colegioId, actorDe(auth));
    return { success: true, data };
  }

  @Get('colegios/:id/export')
  async exportarColegio(
    @Param('id') id: string,
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ExportacionColegio> {
    const colegioId = z.uuid('Identificador inválido').parse(id);
    const datos = await this.service.exportarColegio(colegioId, actorDe(auth));
    const codigo = String(datos.colegio['codigo'] ?? 'colegio');
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="colegio-${codigo}-${fecha}.json"`);
    return datos;
  }

  @Post('purgas')
  @HttpCode(200)
  async purgar(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<PurgaColegiosPlataforma>> {
    const data = await this.service.purgarVencidos(actorDe(auth));
    return { success: true, data };
  }
}
