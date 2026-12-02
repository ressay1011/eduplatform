/**
 * CalificacionesService — planilla, evaluaciones y cierre.
 * La carga y el período se validan dos veces: pertenencia al colegio y fechas.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  NivelDesempeno,
  type ActualizarEvaluacionRequest,
  type CargaAcademica,
  type ConsultaNotasQuery,
  type CrearEvaluacionRequest,
  type GuardarNotasRequest,
  type NotaConsulta,
  type PlanillaCalificacion,
  type ResultadoCierre,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { CalificacionesRepository } from './calificaciones.repository';

export interface ActorCalificaciones {
  colegioId: string;
  usuarioId: string;
  esAdmin: boolean;
  puedeVerTodas: boolean;
}

function contexto(actor: ActorCalificaciones): TenantContext {
  return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
}

@Injectable()
export class CalificacionesService {
  constructor(
    private readonly repo: CalificacionesRepository,
    private readonly audit: AuditService,
  ) {}

  async cargas(actor: ActorCalificaciones): Promise<CargaAcademica[]> {
    return this.repo.cargas(contexto(actor), actor.usuarioId, actor.esAdmin || actor.puedeVerTodas);
  }

  private async carga(actor: ActorCalificaciones, cargaId: string): Promise<CargaAcademica> {
    const carga = await this.repo.cargaPorId(contexto(actor), cargaId);
    if (carga === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Carga académica no encontrada');
    if (!actor.esAdmin && !actor.puedeVerTodas && carga.docenteId !== actor.usuarioId) {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'No tienes acceso a esta carga');
    }
    return carga;
  }

  private async periodoAbierto(
    actor: ActorCalificaciones,
    periodoId: string,
    anioLectivoId: string,
  ): Promise<void> {
    const periodo = await this.repo.periodo(contexto(actor), periodoId);
    if (periodo === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Período no encontrado');
    if (periodo.anioLectivoId !== anioLectivoId) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'El período no pertenece al año de la carga',
      );
    }
    if (periodo.estado === 'CERRADO') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'El período está cerrado');
    }
  }

  async planilla(
    actor: ActorCalificaciones,
    cargaId: string,
    periodoId: string,
  ): Promise<PlanillaCalificacion> {
    await this.carga(actor, cargaId);
    const planilla = await this.repo.planilla(contexto(actor), cargaId, periodoId);
    if (planilla === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Planilla no encontrada');
    return planilla;
  }

  async periodos(actor: ActorCalificaciones, anioLectivoId: string) {
    return this.repo.periodosDeCarga(contexto(actor), anioLectivoId);
  }

  async crearEvaluacion(
    actor: ActorCalificaciones,
    cargaId: string,
    datos: CrearEvaluacionRequest,
  ): Promise<{ id: string }> {
    const carga = await this.carga(actor, cargaId);
    await this.periodoAbierto(actor, datos.periodoId, carga.anioLectivoId);
    const suma = await this.repo.sumaPorcentajes(contexto(actor), carga, datos.periodoId);
    if (suma + datos.porcentaje > 100) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        `Los porcentajes ya suman ${suma}%; no puedes agregar ${datos.porcentaje}%`,
      );
    }
    const fila = await this.repo.crearEvaluacion(contexto(actor), carga, datos);
    await this.auditar(actor, 'CREATE', 'evaluaciones', fila.id, 'evaluación creada');
    return fila;
  }

  async actualizarEvaluacion(
    actor: ActorCalificaciones,
    evaluacionId: string,
    datos: ActualizarEvaluacionRequest,
  ): Promise<{ id: string }> {
    const info = await this.validarEvaluacion(actor, evaluacionId);
    if (datos.porcentaje !== undefined) {
      const carga = (await this.repo.cargas(contexto(actor), actor.usuarioId, true)).find(
        (fila) =>
          fila.grupoId === info.grupoId &&
          fila.asignaturaId === info.asignaturaId &&
          fila.docenteId === info.docenteId,
      );
      if (carga !== undefined) {
        const suma = await this.repo.sumaPorcentajes(contexto(actor), carga, info.periodoId);
        if (suma - info.porcentaje + datos.porcentaje > 100) {
          throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'Los porcentajes superan 100%');
        }
      }
    }
    const cambiada = await this.repo.actualizarEvaluacion(contexto(actor), evaluacionId, datos);
    if (!cambiada) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Evaluación no encontrada');
    await this.auditar(actor, 'UPDATE', 'evaluaciones', evaluacionId, 'evaluación actualizada');
    return { id: evaluacionId };
  }

  async eliminarEvaluacion(
    actor: ActorCalificaciones,
    evaluacionId: string,
  ): Promise<{ id: string }> {
    await this.validarEvaluacion(actor, evaluacionId);
    const eliminada = await this.repo.eliminarEvaluacion(contexto(actor), evaluacionId);
    if (!eliminada) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Evaluación no encontrada');
    await this.auditar(actor, 'DELETE', 'evaluaciones', evaluacionId, 'evaluación eliminada');
    return { id: evaluacionId };
  }

  /** Carga de la evaluación + período abierto + acceso del docente. */
  private async validarEvaluacion(
    actor: ActorCalificaciones,
    evaluacionId: string,
  ): Promise<NonNullable<Awaited<ReturnType<CalificacionesRepository['evaluacionPorId']>>>> {
    const info = await this.repo.evaluacionPorId(contexto(actor), evaluacionId);
    if (info === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Evaluación no encontrada');
    if (!actor.esAdmin && !actor.puedeVerTodas && info.docenteId !== actor.usuarioId) {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'No tienes acceso a esta evaluación');
    }
    const cargas = await this.repo.cargas(
      contexto(actor),
      actor.usuarioId,
      actor.esAdmin || actor.puedeVerTodas,
    );
    const carga = cargas.find(
      (fila) =>
        fila.grupoId === info.grupoId &&
        fila.asignaturaId === info.asignaturaId &&
        fila.docenteId === info.docenteId,
    );
    if (carga === undefined) {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'La evaluación no pertenece a una carga accesible');
    }
    await this.periodoAbierto(actor, info.periodoId, carga.anioLectivoId);
    return info;
  }

  async guardarNotas(
    actor: ActorCalificaciones,
    cargaId: string,
    datos: GuardarNotasRequest,
  ): Promise<{ guardadas: number }> {
    const carga = await this.carga(actor, cargaId);
    await this.periodoAbierto(actor, datos.periodoId, carga.anioLectivoId);
    let guardadas = 0;
    for (const fila of datos.notas) {
      if (
        !(await this.repo.evaluacionPertenece(
          contexto(actor),
          fila.evaluacionId,
          carga,
          datos.periodoId,
        ))
      ) {
        throw apiError(
          ErrorCodes.VALIDATION_ERROR,
          400,
          'Hay una evaluación que no pertenece a la carga',
        );
      }
      if (!(await this.repo.estudianteEnGrupo(contexto(actor), fila.estudianteId, carga.grupoId))) {
        throw apiError(
          ErrorCodes.VALIDATION_ERROR,
          400,
          'Hay un estudiante que no pertenece al grupo',
        );
      }
      await this.repo.guardarNotas(
        contexto(actor),
        fila.evaluacionId,
        fila.estudianteId,
        fila.nota,
        actor.usuarioId,
      );
      guardadas += 1;
    }
    await this.auditar(actor, 'UPDATE', 'calificaciones', cargaId, 'notas guardadas');
    return { guardadas };
  }

  async cerrarPeriodo(
    actor: ActorCalificaciones,
    periodoId: string,
    grupoId: string,
  ): Promise<ResultadoCierre> {
    const cargas = (await this.repo.cargas(contexto(actor), actor.usuarioId, true)).filter(
      (carga) => carga.grupoId === grupoId,
    );
    if (cargas.length === 0) throw apiError(ErrorCodes.NOT_FOUND, 404, 'No hay cargas en el grupo');
    const periodo = await this.repo.periodo(contexto(actor), periodoId);
    if (periodo === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Período no encontrado');

    const estudiantes = new Set<string>();
    const acumulados = new Map<
      string,
      {
        areaId: string;
        asignaturaId: string | null;
        suma: number;
        peso: number;
        incompleta: boolean;
      }
    >();
    let sinCalificar = 0;
    let niveles: unknown = null;

    for (const carga of cargas) {
      const datos = await this.repo.datosCierre(contexto(actor), carga, periodoId);
      if (niveles === null) niveles = datos.config.niveles;
      for (const est of datos.estudiantes) estudiantes.add(est.id);
      for (const fila of datos.filas) {
        if (fila.nota === null) {
          sinCalificar += 1;
          continue;
        }
        const clave =
          datos.config.valoracionPor === 'AREA'
            ? `${fila.estudianteId}:${fila.areaId}`
            : `${fila.estudianteId}:${fila.areaId}:${fila.asignaturaId}`;
        const actual = acumulados.get(clave) ?? {
          areaId: fila.areaId,
          asignaturaId: datos.config.valoracionPor === 'AREA' ? null : fila.asignaturaId,
          suma: 0,
          peso: 0,
          incompleta: false,
        };
        actual.suma += fila.nota * fila.porcentaje;
        actual.peso += fila.porcentaje;
        acumulados.set(clave, actual);
      }
    }

    let notas = 0;
    for (const [clave, valor] of acumulados) {
      const estudianteId = clave.split(':')[0] ?? '';
      if (estudianteId === '') continue;
      const notaFinal = valor.peso === 0 ? null : Math.round((valor.suma / valor.peso) * 100) / 100;
      const nivel = this.nivel(notaFinal, niveles);
      await this.repo.guardarNotaPeriodo(contexto(actor), {
        periodoId,
        estudianteId,
        grupoId,
        areaId: valor.areaId,
        asignaturaId: valor.asignaturaId,
        notaFinal,
        nivelDesempeno: nivel,
        usuarioId: actor.usuarioId,
        tipoCierre: 'MANUAL_ANTICIPADO',
      });
      notas += 1;
    }
    await this.repo.cerrarPeriodo(contexto(actor), periodoId);
    await this.auditar(actor, 'UPDATE', 'periodos', periodoId, 'período cerrado');
    return { periodoId, estudiantes: estudiantes.size, notas, sinCalificar };
  }

  async consulta(actor: ActorCalificaciones, filtros: ConsultaNotasQuery): Promise<NotaConsulta[]> {
    return this.repo.consulta(contexto(actor), filtros);
  }

  async reabrirPeriodo(actor: ActorCalificaciones, periodoId: string): Promise<{ id: string }> {
    const periodo = await this.repo.periodo(contexto(actor), periodoId);
    if (periodo === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Período no encontrado');
    await this.repo.reabrirPeriodo(contexto(actor), periodoId);
    await this.auditar(actor, 'UPDATE', 'periodos', periodoId, 'período reabierto');
    return { id: periodoId };
  }

  private nivel(nota: number | null, niveles: unknown): NivelDesempeno | null {
    if (nota === null) return null;
    const orden: NivelDesempeno[] = [
      NivelDesempeno.SUPERIOR,
      NivelDesempeno.ALTO,
      NivelDesempeno.BASICO,
      NivelDesempeno.BAJO,
    ];
    if (typeof niveles === 'object' && niveles !== null) {
      for (const clave of orden) {
        const rango = Reflect.get(niveles, clave);
        if (typeof rango === 'object' && rango !== null) {
          const min = Reflect.get(rango, 'min');
          if (typeof min === 'number' && nota >= min) return clave;
        }
      }
    }
    if (nota >= 4.6) return NivelDesempeno.SUPERIOR;
    if (nota >= 4.0) return NivelDesempeno.ALTO;
    if (nota >= 3.0) return NivelDesempeno.BASICO;
    return NivelDesempeno.BAJO;
  }

  private async auditar(
    actor: ActorCalificaciones,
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
}
