/**
 * HorariosService — reglas de asignación y choques.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  type CrearHorarioRequest,
  type HorarioAcademico,
  type ListarHorariosQuery,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { AcademicoRepository } from '../academico/academico.repository';
import { HorariosRepository } from './horarios.repository';

export interface ActorHorarios {
  colegioId: string;
  usuarioId: string;
}

function contexto(actor: ActorHorarios): TenantContext {
  return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
}

@Injectable()
export class HorariosService {
  constructor(
    private readonly repo: HorariosRepository,
    private readonly academico: AcademicoRepository,
    private readonly audit: AuditService,
  ) {}

  listar(actor: ActorHorarios, filtros: ListarHorariosQuery): Promise<HorarioAcademico[]> {
    return this.repo.listar(contexto(actor), filtros);
  }

  async crear(actor: ActorHorarios, datos: CrearHorarioRequest): Promise<{ id: string }> {
    const ctx = contexto(actor);
    if (!(await this.repo.bloqueExiste(ctx, datos.bloqueId))) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Bloque horario no encontrado');
    }
    if (!(await this.academico.grupoExiste(ctx, datos.grupoId))) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Grupo no encontrado');
    }
    if (!(await this.academico.asignaturaExiste(ctx, datos.asignaturaId))) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Asignatura no encontrada');
    }
    if (await this.repo.existeGrupoEnBloque(ctx, datos.bloqueId, datos.grupoId)) {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'El grupo ya tiene clase en ese bloque');
    }
    if (await this.repo.existeDocenteEnBloque(ctx, datos.bloqueId, datos.docenteId)) {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'El docente ya tiene clase en ese bloque');
    }
    if (
      datos.aulaId !== undefined &&
      (await this.repo.existeAulaEnBloque(ctx, datos.bloqueId, datos.aulaId))
    ) {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'El aula ya está ocupada en ese bloque');
    }

    const fila = await this.repo.crear(ctx, datos);
    await this.audit.registrar({
      accion: 'CREATE',
      entidad: 'horarios',
      entidadId: fila.id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'horario asignado' },
    });
    return fila;
  }

  async eliminar(actor: ActorHorarios, id: string): Promise<{ id: string }> {
    const eliminado = await this.repo.eliminar(contexto(actor), id);
    if (!eliminado) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Horario no encontrado');
    await this.audit.registrar({
      accion: 'DELETE',
      entidad: 'horarios',
      entidadId: id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'horario eliminado' },
    });
    return { id };
  }
}
