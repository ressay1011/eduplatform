/**
 * AcadémicoService — reglas de estructura del colegio.
 * El controller valida permisos; aquí se valida la coherencia del año y se audita.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  type CrearAnioRequest,
  type CrearAreaRequest,
  type CrearAsignaturaRequest,
  type CrearAulaRequest,
  type CrearBloqueRequest,
  type CrearCargaRequest,
  type CrearGrupoRequest,
  type CrearPeriodoRequest,
  type ActualizarPeriodoRequest,
  type PanoramaAcademico,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { AcademicoRepository } from './academico.repository';

export interface ActorAcademico {
  colegioId: string;
  usuarioId: string;
}

function contexto(actor: ActorAcademico): TenantContext {
  return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
}

function esUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const codigo = Reflect.get(error, 'code');
  const causa = Reflect.get(error, 'cause');
  return (
    codigo === '23505' ||
    (typeof causa === 'object' && causa !== null && Reflect.get(causa, 'code') === '23505')
  );
}

function esForeignKeyViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const codigo = Reflect.get(error, 'code');
  const causa = Reflect.get(error, 'cause');
  return (
    codigo === '23503' ||
    (typeof causa === 'object' && causa !== null && Reflect.get(causa, 'code') === '23503')
  );
}

@Injectable()
export class AcademicoService {
  constructor(
    private readonly repo: AcademicoRepository,
    private readonly audit: AuditService,
  ) {}

  panorama(actor: ActorAcademico): Promise<PanoramaAcademico> {
    return this.repo.panorama(contexto(actor));
  }

  private async anioActivo(actor: ActorAcademico): Promise<string> {
    const anio = await this.repo.anioActivo(contexto(actor));
    if (anio === null) {
      throw apiError(ErrorCodes.INVALID_INPUT, 409, 'Activa un año lectivo antes de continuar');
    }
    return anio.id;
  }

  private async auditar(
    actor: ActorAcademico,
    accion: 'CREATE' | 'UPDATE' | 'DELETE',
    entidad: string,
    entidadId: string,
    motivo: string,
  ): Promise<void> {
    await this.audit.registrar({
      accion,
      entidad,
      entidadId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo },
    });
  }

  async crearAnio(actor: ActorAcademico, datos: CrearAnioRequest): Promise<{ id: string }> {
    if (datos.fechaInicio >= datos.fechaFin) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'El inicio del año debe ser anterior al fin',
      );
    }
    try {
      const fila = await this.repo.crearAnio(contexto(actor), datos);
      await this.auditar(actor, 'CREATE', 'anios_lectivos', fila.id, 'año lectivo creado');
      return { id: fila.id };
    } catch (error) {
      if (esUniqueViolation(error)) {
        throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ya existe un año lectivo con ese número');
      }
      throw error;
    }
  }

  async crearPeriodo(actor: ActorAcademico, datos: CrearPeriodoRequest): Promise<{ id: string }> {
    if (datos.fechaInicio >= datos.fechaFin) {
      throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'El período debe empezar antes de terminar');
    }
    if (datos.fechaAperturaNotas > datos.fechaCierreNotas) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'La apertura de notas no puede ser posterior al cierre',
      );
    }
    const anioId = await this.anioActivo(actor);
    try {
      const fila = await this.repo.crearPeriodo(contexto(actor), anioId, datos);
      await this.auditar(actor, 'CREATE', 'periodos', fila.id, 'período creado');
      return { id: fila.id };
    } catch (error) {
      if (esUniqueViolation(error)) {
        throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ese número de período ya existe');
      }
      throw error;
    }
  }

  async actualizarPeriodo(
    actor: ActorAcademico,
    periodoId: string,
    datos: ActualizarPeriodoRequest,
  ): Promise<{ id: string }> {
    if (
      datos.fechaInicio !== undefined &&
      datos.fechaFin !== undefined &&
      datos.fechaInicio >= datos.fechaFin
    ) {
      throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'El período debe empezar antes de terminar');
    }
    const cambiado = await this.repo.actualizarPeriodo(contexto(actor), periodoId, datos);
    if (!cambiado) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Período no encontrado');
    await this.auditar(actor, 'UPDATE', 'periodos', periodoId, 'período actualizado');
    return { id: periodoId };
  }

  private async eliminar(
    actor: ActorAcademico,
    entidad: string,
    id: string,
    accion: () => Promise<boolean>,
  ): Promise<{ id: string }> {
    try {
      const eliminado = await accion();
      if (!eliminado) throw apiError(ErrorCodes.NOT_FOUND, 404, `${entidad} no encontrado`);
    } catch (error) {
      if (esForeignKeyViolation(error)) {
        throw apiError(
          ErrorCodes.CONFLICT,
          409,
          `${entidad} tiene datos asociados; retíralos antes de eliminarlo`,
        );
      }
      throw error;
    }
    await this.auditar(actor, 'DELETE', entidad, id, `${entidad} eliminado`);
    return { id };
  }

  eliminarGrupo(actor: ActorAcademico, id: string): Promise<{ id: string }> {
    return this.eliminar(actor, 'grupo', id, () => this.repo.eliminarGrupo(contexto(actor), id));
  }

  eliminarCarga(actor: ActorAcademico, id: string): Promise<{ id: string }> {
    return this.eliminar(actor, 'carga', id, () => this.repo.eliminarCarga(contexto(actor), id));
  }

  eliminarArea(actor: ActorAcademico, id: string): Promise<{ id: string }> {
    return this.eliminar(actor, 'área', id, () => this.repo.eliminarArea(contexto(actor), id));
  }

  eliminarAsignatura(actor: ActorAcademico, id: string): Promise<{ id: string }> {
    return this.eliminar(actor, 'asignatura', id, () =>
      this.repo.eliminarAsignatura(contexto(actor), id),
    );
  }

  eliminarAula(actor: ActorAcademico, id: string): Promise<{ id: string }> {
    return this.eliminar(actor, 'aula', id, () => this.repo.eliminarAula(contexto(actor), id));
  }

  eliminarBloque(actor: ActorAcademico, id: string): Promise<{ id: string }> {
    return this.eliminar(actor, 'bloque', id, () => this.repo.eliminarBloque(contexto(actor), id));
  }

  async activarAnio(actor: ActorAcademico, anioId: string): Promise<{ id: string }> {
    const anio = await this.repo.anioPorId(contexto(actor), anioId);
    if (anio === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Año lectivo no encontrado');
    await this.repo.activarAnio(contexto(actor), anioId);
    await this.auditar(actor, 'UPDATE', 'anios_lectivos', anioId, 'año lectivo activado');
    return { id: anioId };
  }

  async crearArea(actor: ActorAcademico, datos: CrearAreaRequest): Promise<{ id: string }> {
    try {
      const fila = await this.repo.crearArea(contexto(actor), datos);
      await this.auditar(actor, 'CREATE', 'areas', fila.id, 'área creada');
      return fila;
    } catch (error) {
      if (esUniqueViolation(error)) {
        throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ya existe un área con ese nombre');
      }
      throw error;
    }
  }

  async crearAsignatura(
    actor: ActorAcademico,
    datos: CrearAsignaturaRequest,
  ): Promise<{ id: string }> {
    const fila = await this.repo.crearAsignatura(contexto(actor), datos);
    await this.auditar(actor, 'CREATE', 'asignaturas', fila.id, 'asignatura creada');
    return fila;
  }

  async crearGrupo(actor: ActorAcademico, datos: CrearGrupoRequest): Promise<{ id: string }> {
    const anioId = await this.anioActivo(actor);
    try {
      const fila = await this.repo.crearGrupo(contexto(actor), anioId, datos);
      await this.auditar(actor, 'CREATE', 'grupos', fila.id, 'grupo creado');
      return fila;
    } catch (error) {
      if (esUniqueViolation(error)) {
        throw apiError(
          ErrorCodes.ALREADY_EXISTS,
          409,
          'Ese grupo ya existe en la sede, grado, letra y jornada',
        );
      }
      throw error;
    }
  }

  async crearCarga(actor: ActorAcademico, datos: CrearCargaRequest): Promise<{ id: string }> {
    const anioId = await this.anioActivo(actor);
    try {
      const fila = await this.repo.crearCarga(contexto(actor), anioId, datos);
      await this.auditar(actor, 'CREATE', 'docentes_asignaturas_grupos', fila.id, 'carga creada');
      return fila;
    } catch (error) {
      if (esUniqueViolation(error)) {
        throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Esa carga ya está asignada');
      }
      throw error;
    }
  }

  async crearAula(actor: ActorAcademico, datos: CrearAulaRequest): Promise<{ id: string }> {
    try {
      const fila = await this.repo.crearAula(contexto(actor), datos);
      await this.auditar(actor, 'CREATE', 'aulas', fila.id, 'aula creada');
      return fila;
    } catch (error) {
      if (esUniqueViolation(error)) {
        throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ya existe un aula con ese nombre');
      }
      throw error;
    }
  }

  async crearBloque(actor: ActorAcademico, datos: CrearBloqueRequest): Promise<{ id: string }> {
    if (datos.horaInicio >= datos.horaFin) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'La hora de inicio debe ser anterior al fin',
      );
    }
    const anioId = await this.anioActivo(actor);
    try {
      const fila = await this.repo.crearBloque(contexto(actor), anioId, datos);
      await this.auditar(actor, 'CREATE', 'bloques_horarios', fila.id, 'bloque creado');
      return fila;
    } catch (error) {
      if (esUniqueViolation(error)) {
        throw apiError(
          ErrorCodes.ALREADY_EXISTS,
          409,
          'Ese número de bloque ya existe para el día y la jornada',
        );
      }
      throw error;
    }
  }
}
