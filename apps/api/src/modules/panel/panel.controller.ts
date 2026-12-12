/** PanelController — /api/panel. */
import { Controller, Get } from '@nestjs/common';
import {
  ErrorCodes,
  type ApiResponse,
  type AuditoriaEntrada,
  type PanelResumen,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import type { AuthContext, ColegioAuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { PanelService, type ActorPanel } from './panel.service';

@Controller('panel')
export class PanelController {
  constructor(private readonly panel: PanelService) {}

  private actor(auth: AuthContext): ActorPanel {
    if (auth.tipo !== 'colegio') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'El panel es exclusivo de usuarios del colegio');
    }
    const colegio = auth as ColegioAuthContext;
    return {
      tipo: 'colegio',
      colegioId: colegio.colegio.id,
      usuarioId: colegio.usuario.id,
      esAdmin: colegio.esAdmin,
      permisos: colegio.permisos,
    };
  }

  @Get()
  async resumen(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<PanelResumen>> {
    return { success: true, data: await this.panel.resumen(this.actor(auth)) };
  }

  @Get('auditoria')
  @RequirePermission('auditoria.ver')
  async auditoria(@CurrentAuth() auth: AuthContext): Promise<ApiResponse<AuditoriaEntrada[]>> {
    return { success: true, data: await this.panel.auditoria(this.actor(auth)) };
  }
}
