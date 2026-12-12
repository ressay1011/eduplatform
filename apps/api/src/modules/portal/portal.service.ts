/** PortalService — resumen del estudiante/acudiente con vínculo comprobado. */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import { ErrorCodes, type EstudiantePortal, type ResumenPortal } from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { PortalRepository } from './portal.repository';

export interface ActorPortal {
  colegioId: string;
  usuarioId: string;
}

function contexto(actor: ActorPortal): TenantContext {
  return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
}

@Injectable()
export class PortalService {
  constructor(
    private readonly repo: PortalRepository,
    private readonly audit: AuditService,
  ) {}

  estudiantes(actor: ActorPortal): Promise<EstudiantePortal[]> {
    return this.repo.estudiantesDe(contexto(actor), actor.usuarioId);
  }

  async resumen(
    actor: ActorPortal,
    estudianteId: string,
    periodoId: string | null,
  ): Promise<ResumenPortal> {
    const resumen = await this.repo.resumen(contexto(actor), estudianteId, periodoId);
    if (resumen === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Estudiante no vinculado a tu cuenta');
    }
    await this.audit.registrar({
      accion: 'READ',
      entidad: 'portal_estudiante',
      entidadId: estudianteId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'consulta del portal' },
    });
    return resumen;
  }
}
