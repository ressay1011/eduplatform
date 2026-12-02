/** AsistenciaService — valida grupo y matrícula antes de guardar la lista. */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  type ConsultarAsistenciaQuery,
  type GuardarAsistenciaRequest,
  type PlanillaAsistencia,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { AsistenciaRepository } from './asistencia.repository';

export interface ActorAsistencia {
  colegioId: string;
  usuarioId: string;
  /** Admin o coordinador: puede consultar/registrar cualquier grupo del colegio. */
  puedeVerTodos: boolean;
}

function contexto(actor: ActorAsistencia): TenantContext {
  return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
}

@Injectable()
export class AsistenciaService {
  constructor(
    private readonly repo: AsistenciaRepository,
    private readonly audit: AuditService,
  ) {}

  async consultar(
    actor: ActorAsistencia,
    filtros: ConsultarAsistenciaQuery,
  ): Promise<PlanillaAsistencia> {
    await this.asegurarGrupo(actor, filtros.grupoId);
    const planilla = await this.repo.planilla(contexto(actor), filtros.grupoId, filtros.fecha);
    if (planilla === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Grupo no encontrado');
    return planilla;
  }

  async guardar(
    actor: ActorAsistencia,
    datos: GuardarAsistenciaRequest,
  ): Promise<{ guardadas: number }> {
    await this.asegurarGrupo(actor, datos.grupoId);
    if (!(await this.repo.grupoExiste(contexto(actor), datos.grupoId))) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Grupo no encontrado');
    }
    for (const fila of datos.registros) {
      if (!(await this.repo.estudianteEnGrupo(contexto(actor), fila.estudianteId, datos.grupoId))) {
        throw apiError(
          ErrorCodes.VALIDATION_ERROR,
          400,
          'Hay un estudiante que no pertenece al grupo',
        );
      }
    }
    await this.repo.guardar(contexto(actor), datos, actor.usuarioId);
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'asistencias_diarias',
      entidadId: datos.grupoId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: `asistencia ${datos.fecha}` },
    });
    return { guardadas: datos.registros.length };
  }

  private async asegurarGrupo(actor: ActorAsistencia, grupoId: string): Promise<void> {
    if (actor.puedeVerTodos) return;
    if (!(await this.repo.docenteDictaGrupo(contexto(actor), actor.usuarioId, grupoId))) {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'No dictas clases en este grupo');
    }
  }
}
