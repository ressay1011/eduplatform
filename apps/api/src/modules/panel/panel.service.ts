/** PanelService — arma el inicio según el rol y los permisos reales. */
import { Injectable } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  type AuditoriaEntrada,
  type PanelModulo,
  type PanelResumen,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { PanelRepository } from './panel.repository';

export interface ActorPanel {
  colegioId: string;
  usuarioId: string;
  esAdmin: boolean;
  permisos: readonly string[];
  tipo: 'colegio';
}

const MODULOS: { modulo: PanelModulo; permiso: string }[] = [
  {
    modulo: {
      id: 'academico',
      titulo: 'Estructura académica',
      descripcion: 'Años, períodos, grados, grupos, áreas y cargas',
      ruta: '/dashboard/academico',
      icono: 'school',
    },
    permiso: 'configuracion.ver',
  },
  {
    modulo: {
      id: 'horarios',
      titulo: 'Horarios',
      descripcion: 'Bloques y clases por grupo o docente',
      ruta: '/dashboard/horarios',
      icono: 'calendar_month',
    },
    permiso: 'horarios.ver',
  },
  {
    modulo: {
      id: 'asistencia',
      titulo: 'Asistencia',
      descripcion: 'Lista diaria por grupo y fecha',
      ruta: '/dashboard/asistencia',
      icono: 'fact_check',
    },
    permiso: 'asistencia.ver',
  },
  {
    modulo: {
      id: 'calificaciones',
      titulo: 'Calificaciones',
      descripcion: 'Planillas, evaluaciones y cierre de período',
      ruta: '/dashboard/calificaciones',
      icono: 'grade',
    },
    permiso: 'calificaciones.ver_propias',
  },
  {
    modulo: {
      id: 'calificaciones-todas',
      titulo: 'Consulta de notas',
      descripcion: 'Notas cerradas de todos los grupos',
      ruta: '/dashboard/calificaciones/consulta',
      icono: 'analytics',
    },
    permiso: 'calificaciones.ver_todas',
  },
  {
    modulo: {
      id: 'personas',
      titulo: 'Estudiantes',
      descripcion: 'Datos, acudientes y matrículas',
      ruta: '/dashboard/personas/estudiantes',
      icono: 'groups',
    },
    permiso: 'estudiantes.ver',
  },
  {
    modulo: {
      id: 'documentos',
      titulo: 'Documentos',
      descripcion: 'Certificados y plantillas institucionales',
      ruta: '/dashboard/documentos',
      icono: 'description',
    },
    permiso: 'documentos.generar',
  },
  {
    modulo: {
      id: 'usuarios',
      titulo: 'Usuarios y roles',
      descripcion: 'Cuentas, permisos y sedes',
      ruta: '/dashboard/usuarios',
      icono: 'manage_accounts',
    },
    permiso: 'usuarios.ver',
  },
  {
    modulo: {
      id: 'auditoria',
      titulo: 'Auditoría',
      descripcion: 'Últimos accesos y cambios sensibles',
      ruta: '/dashboard/auditoria',
      icono: 'shield',
    },
    permiso: 'auditoria.ver',
  },
  {
    modulo: {
      id: 'portal',
      titulo: 'Mi portal',
      descripcion: 'Notas, horario y certificados',
      ruta: '/portal',
      icono: 'account_circle',
    },
    permiso: 'portal.consultar',
  },
];

@Injectable()
export class PanelService {
  constructor(private readonly repo: PanelRepository) {}

  private contexto(actor: ActorPanel): TenantContext {
    return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
  }

  async resumen(actor: ActorPanel): Promise<PanelResumen> {
    const perfil = await this.repo.perfil(this.contexto(actor));
    if (perfil === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Usuario no encontrado');
    const permisos = new Set(actor.esAdmin ? MODULOS.map((m) => m.permiso) : actor.permisos);
    const esDocente = !actor.esAdmin && permisos.has('calificaciones.ver_propias');
    const metricas = await this.repo.metricas(this.contexto(actor), esDocente, actor.usuarioId);
    const periodo = await this.repo.periodoActual(this.contexto(actor));
    const modulos = MODULOS.filter(({ permiso }) => permisos.has(permiso)).map(
      ({ modulo }) => modulo,
    );
    const conteoPendientes = await this.repo.pendientes(
      this.contexto(actor),
      esDocente,
      actor.usuarioId,
      periodo?.id ?? null,
    );
    const pendientes: PanelResumen['pendientes'] = [];
    if (conteoPendientes.cargasSinPlanilla > 0) {
      pendientes.push({
        id: 'planillas',
        titulo: 'Planillas sin evaluaciones',
        detalle: `${conteoPendientes.cargasSinPlanilla} cargas del período no tienen evaluaciones`,
        ruta: '/dashboard/calificaciones',
      });
    }
    if (conteoPendientes.gruposSinHorario > 0) {
      pendientes.push({
        id: 'horarios',
        titulo: 'Grupos sin horario',
        detalle: `${conteoPendientes.gruposSinHorario} grupos aún no tienen bloques asignados`,
        ruta: '/dashboard/horarios',
      });
    }
    if (actor.esAdmin && conteoPendientes.solicitudesRecuperacion > 0) {
      pendientes.push({
        id: 'recuperaciones',
        titulo: 'Solicitudes de acceso',
        detalle: `${conteoPendientes.solicitudesRecuperacion} ${
          conteoPendientes.solicitudesRecuperacion === 1 ? 'persona espera' : 'personas esperan'
        } restablecer su contraseña`,
        ruta: '/dashboard/usuarios#solicitudes',
      });
    }

    const alertas: PanelResumen['alertas'] = [];
    if (!perfil.onboardingCompletado) {
      alertas.push({
        id: 'onboarding',
        tipo: 'advertencia',
        mensaje: 'El colegio aún no termina la configuración inicial.',
        ruta: '/onboarding',
      });
    }
    if (periodo === null) {
      alertas.push({
        id: 'sin-periodo',
        tipo: 'advertencia',
        mensaje: 'No hay un período activo. Configúralo antes de calificar.',
        ruta: '/dashboard/academico',
      });
    }
    if (esDocente && metricas.cargas === 0) {
      alertas.push({
        id: 'sin-cargas',
        tipo: 'info',
        mensaje: 'Todavía no tienes cargas académicas asignadas.',
        ruta: '/dashboard/academico',
      });
    }
    if (metricas.estudiantes === 0) {
      alertas.push({
        id: 'sin-estudiantes',
        tipo: 'info',
        mensaje: 'Aún no hay estudiantes matriculados en el colegio.',
        ruta: '/dashboard/personas/estudiantes',
      });
    }

    const metricaBase = esDocente
      ? [
          {
            id: 'estudiantes',
            etiqueta: 'Mis estudiantes',
            valor: String(
              await this.repo.estudiantesDeDocente(this.contexto(actor), actor.usuarioId),
            ),
            detalle: 'en tus grupos',
            tono: 'info' as const,
          },
          {
            id: 'cargas',
            etiqueta: 'Mis cargas',
            valor: String(metricas.cargas),
            detalle: 'asignaturas y grupos',
            tono: 'neutral' as const,
          },
          {
            id: 'evaluaciones',
            etiqueta: 'Evaluaciones',
            valor: String(metricas.evaluaciones),
            detalle: 'creadas',
            tono: 'neutral' as const,
          },
          {
            id: 'grupos',
            etiqueta: 'Grupos',
            valor: String(metricas.grupos),
            detalle: 'en el colegio',
            tono: 'neutral' as const,
          },
        ]
      : [
          {
            id: 'estudiantes',
            etiqueta: 'Estudiantes',
            valor: String(metricas.estudiantes),
            detalle: 'matriculados',
            tono: 'info' as const,
          },
          {
            id: 'empleados',
            etiqueta: 'Equipo',
            valor: String(metricas.empleados),
            detalle: 'usuarios activos',
            tono: 'neutral' as const,
          },
          {
            id: 'grupos',
            etiqueta: 'Grupos',
            valor: String(metricas.grupos),
            detalle: 'en el año activo',
            tono: 'neutral' as const,
          },
          {
            id: 'asistencia',
            etiqueta: 'Asistencia hoy',
            valor: String(metricas.asistenciaHoy),
            detalle: 'registros presentes',
            tono: 'exito' as const,
          },
        ];

    return {
      rol: perfil.rol ?? (perfil.esAdmin ? 'Administrador' : 'Usuario'),
      nombre: perfil.nombre,
      colegioNombre: perfil.colegioNombre,
      periodo,
      metricas: metricaBase,
      modulos,
      alertas,
      pendientes,
    };
  }

  auditoria(actor: ActorPanel): Promise<AuditoriaEntrada[]> {
    return this.repo.auditoria(this.contexto(actor));
  }
}
