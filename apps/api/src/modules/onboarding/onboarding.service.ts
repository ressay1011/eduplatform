/**
 * OnboardingService — reglas del wizard de configuración inicial.
 *
 * Solo el admin del colegio lo ejecuta. El mínimo para cerrar el wizard es
 * 1 sede con jornada + 1 curso; personal y estudiantes quedan como checklist.
 * Cada paso guarda avance (`onboarding_paso`) para poder reanudar.
 */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  anioLocal,
  type ColegioDane,
  type ColegioOnboardingRequest,
  type EstadoOnboarding,
  type EstructuraOnboardingRequest,
  type Jornada,
  type SedeOnboardingRequest,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { codigoPg } from '../../shared/pg-errors';
import { AuthService } from '../auth/auth.service';
import { DaneService } from './dane.service';
import { OnboardingRepository, type FotoOnboarding } from './onboarding.repository';

export interface ActorOnboarding {
  colegioId: string;
  usuarioId: string;
  esAdmin: boolean;
}

@Injectable()
export class OnboardingService {
  constructor(
    private readonly repo: OnboardingRepository,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly dane: DaneService,
  ) {}

  private contexto(actor: ActorOnboarding): TenantContext {
    return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
  }

  private asegurarAdmin(actor: ActorOnboarding): void {
    if (!actor.esAdmin) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Solo el administrador del colegio puede configurar la institución',
      );
    }
  }

  /** Estado completo (una llamada alimenta los 6 pasos). */
  async estado(actor: ActorOnboarding): Promise<EstadoOnboarding> {
    this.asegurarAdmin(actor);
    const foto = await this.repo.foto(this.contexto(actor));
    return this.aEstado(foto);
  }

  private aEstado(foto: FotoOnboarding): EstadoOnboarding {
    if (foto.colegio === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Colegio no encontrado');
    }
    const colegio = foto.colegio;
    const sedesConJornada = foto.sedes.filter((s) => s.jornadas.length > 0).length;

    return {
      completado: colegio.onboardingCompletadoEn !== null,
      paso: colegio.onboardingPaso,
      anioActual: anioLocal(),
      colegio: {
        id: colegio.id,
        nombre: colegio.nombre,
        nombreOficial: colegio.nombreOficial,
        rector: colegio.rector,
        nit: colegio.nit,
        codigoDane: colegio.codigoDane ?? '',
        municipio: colegio.municipio,
        departamento: colegio.departamento,
        direccion: colegio.direccion,
        telefono: colegio.telefono,
        email: colegio.email,
        calendario: colegio.calendario,
        jornadasMen: (colegio.jornadasMen ?? []) as Jornada[],
      },
      sedes: foto.sedes,
      anioLectivo: foto.anio,
      periodos: foto.periodos,
      estructura: { grados: foto.conteos.grados, cursos: foto.conteos.cursos },
      personal: { total: foto.conteos.personal },
      estudiantes: {
        total: foto.conteos.estudiantes,
        matriculados: foto.conteos.matriculados,
      },
      checklist: [
        {
          clave: 'sedes',
          titulo: 'Sedes y jornadas',
          detalle: `${sedesConJornada} de ${foto.sedes.length} sede(s) con jornada`,
          hecho: foto.sedes.length > 0 && sedesConJornada === foto.sedes.length,
        },
        {
          clave: 'cursos',
          titulo: 'Cursos creados',
          detalle: `${foto.conteos.cursos} curso(s) en ${foto.conteos.grados} grado(s)`,
          hecho: foto.conteos.cursos > 0,
        },
        {
          clave: 'personal',
          titulo: 'Agrega al equipo',
          detalle:
            foto.conteos.personal > 1
              ? `${foto.conteos.personal - 1} persona(s) además del admin`
              : 'Solo está el administrador',
          hecho: foto.conteos.personal > 1,
        },
        {
          clave: 'estudiantes',
          titulo: 'Cargar estudiantes',
          detalle: `${foto.conteos.matriculados} de ${foto.conteos.estudiantes} matriculado(s)`,
          hecho: foto.conteos.matriculados > 0,
        },
        {
          clave: 'roles',
          titulo: 'Revisar roles y permisos',
          detalle: `${foto.conteos.roles} rol(es) configurado(s)`,
          hecho: foto.conteos.roles >= 5,
        },
      ],
    };
  }

  /** Paso 1. */
  async guardarColegio(
    actor: ActorOnboarding,
    datos: ColegioOnboardingRequest,
  ): Promise<EstadoOnboarding> {
    this.asegurarAdmin(actor);
    const contexto = this.contexto(actor);
    // Claves de caché ANTES del cambio: la llave es el código del colegio, que no
    // se edita aquí, pero el nombre y los colores sí: se invalida para que el
    // branding nuevo se vea en la siguiente carga y no espere al TTL.
    const previo = await this.repo.contextoPublico(contexto);

    try {
      await this.repo.guardarColegio(contexto, {
        ...datos,
        periodos: datos.periodos,
      });
    } catch (error) {
      const estado = codigoPg(error);
      if (estado === '23505') {
        throw apiError(
          ErrorCodes.ALREADY_EXISTS,
          409,
          'El código DANE o el dominio del correo del administrador ya están en uso',
        );
      }
      // 23503 = el período que se quiso quitar ya tiene notas o evaluaciones.
      if (estado === '23503') {
        throw apiError(
          ErrorCodes.CONFLICT,
          409,
          'No se pueden quitar períodos que ya tienen notas o evaluaciones en este año lectivo',
        );
      }
      throw error;
    }

    // ADR-005: la caché se invalida explícitamente, nunca se espera el TTL.
    const nuevo = await this.repo.contextoPublico(contexto);
    for (const clave of [previo, nuevo]) {
      if (clave !== null) this.auth.invalidarContextoColegio(clave);
    }

    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'colegios',
      entidadId: actor.colegioId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'onboarding paso 1 (identidad y períodos)' },
    });

    return this.estado(actor);
  }

  /**
   * Consulta el establecimiento en los datos abiertos del MEN por código DANE.
   * Solo el admin: cada clic consume cupo del portal y el resultado prellena el
   * paso 1, que es configuración de la institución.
   */
  async buscarDane(actor: ActorOnboarding, codigo: string): Promise<ColegioDane> {
    this.asegurarAdmin(actor);
    return this.dane.buscar(codigo);
  }

  /** Paso 2. */
  async guardarSede(
    actor: ActorOnboarding,
    datos: SedeOnboardingRequest,
  ): Promise<EstadoOnboarding> {
    this.asegurarAdmin(actor);
    const sedeId = await this.repo.guardarSede(this.contexto(actor), datos);
    if (sedeId === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Sede no encontrada');
    }

    await this.audit.registrar({
      accion: datos.id === undefined ? 'CREATE' : 'UPDATE',
      entidad: 'sedes',
      entidadId: sedeId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'onboarding paso 2 (sede y jornadas)' },
    });

    return this.estado(actor);
  }

  /** Paso 2: quitar una sede (nunca la última, nunca una con cursos). */
  async eliminarSede(actor: ActorOnboarding, sedeId: string): Promise<EstadoOnboarding> {
    this.asegurarAdmin(actor);
    const hecho = await this.repo.eliminarSede(this.contexto(actor), sedeId);

    if (hecho === 'no-existe') {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Esa sede ya no existe.');
    }
    if (hecho === 'ultima') {
      throw apiError(
        ErrorCodes.CONFLICT,
        409,
        'El colegio necesita al menos una sede: crea otra antes de eliminar esta.',
      );
    }
    if (hecho === 'con-cursos') {
      throw apiError(
        ErrorCodes.CONFLICT,
        409,
        'Esa sede ya tiene cursos: elimínalos antes de borrarla.',
      );
    }

    await this.audit.registrar({
      accion: 'DELETE',
      entidad: 'sedes',
      entidadId: sedeId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'onboarding paso 2 (sede y jornadas)' },
    });

    return this.estado(actor);
  }

  /** Paso 3: generador de cursos. */
  async generarEstructura(
    actor: ActorOnboarding,
    datos: EstructuraOnboardingRequest,
  ): Promise<EstadoOnboarding> {
    this.asegurarAdmin(actor);
    const contexto = this.contexto(actor);

    const sede = await this.repo.sedeConAnio(contexto, datos.sedeId);
    if (sede === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Sede no encontrada');
    }
    if (sede.anioId === null) {
      throw apiError(
        ErrorCodes.CONFLICT,
        409,
        'Primero completa el paso 1: año lectivo y períodos',
      );
    }
    if (!sede.jornadas.includes(datos.jornada)) {
      throw apiError(ErrorCodes.INVALID_INPUT, 400, 'Esa jornada no está declarada en la sede');
    }

    const resultado = await this.repo.generarEstructura(contexto, datos, sede.anioId);

    await this.audit.registrar({
      accion: 'CREATE',
      entidad: 'grupos',
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: {
        motivo: 'onboarding paso 3 (generador de cursos)',
        cambios: { creados: { antes: 0, despues: resultado.creados } },
      },
    });

    return this.estado(actor);
  }

  /** Paso 6: valida el mínimo y cierra el wizard. */
  async finalizar(actor: ActorOnboarding): Promise<EstadoOnboarding> {
    this.asegurarAdmin(actor);
    const contexto = this.contexto(actor);
    const { sedesConJornada, cursos } = await this.repo.minimo(contexto);

    if (sedesConJornada === 0) {
      throw apiError(
        ErrorCodes.CONFLICT,
        409,
        'Agrega al menos una sede con su jornada antes de entrar al dashboard',
      );
    }
    if (cursos === 0) {
      throw apiError(
        ErrorCodes.CONFLICT,
        409,
        'Genera al menos un curso antes de entrar al dashboard',
      );
    }

    await this.repo.finalizar(contexto);
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'colegios',
      entidadId: actor.colegioId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'onboarding finalizado' },
    });

    return this.estado(actor);
  }

  /** «Guardar y salir»: recuerda el paso sin cerrar el wizard. */
  async guardarPaso(actor: ActorOnboarding, paso: number): Promise<EstadoOnboarding> {
    this.asegurarAdmin(actor);
    await this.repo.marcarPaso(this.contexto(actor), paso);
    return this.estado(actor);
  }
}
