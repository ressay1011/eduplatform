/**
 * Panel de inicio por rol. El backend arma las métricas y los accesos con
 * los permisos reales de la sesión, no con un menú fijo del frontend.
 */
import type { PeriodoAcademico } from './academico';

export interface PanelMetrica {
  id: string;
  etiqueta: string;
  valor: string;
  detalle: string | null;
  tono: 'neutral' | 'exito' | 'alerta' | 'info';
}

export interface PanelModulo {
  id: string;
  titulo: string;
  descripcion: string;
  ruta: string;
  icono: string;
}

export interface PanelAlerta {
  id: string;
  tipo: 'info' | 'advertencia' | 'error';
  mensaje: string;
  ruta: string | null;
}

export interface PanelPendiente {
  id: string;
  titulo: string;
  detalle: string;
  ruta: string;
}

export interface PanelResumen {
  rol: string;
  nombre: string;
  colegioNombre: string;
  periodo: PeriodoAcademico | null;
  metricas: PanelMetrica[];
  modulos: PanelModulo[];
  alertas: PanelAlerta[];
  pendientes: PanelPendiente[];
}

export interface AuditoriaEntrada {
  id: string;
  fecha: string;
  accion: string;
  entidad: string;
  entidadId: string | null;
  usuario: string | null;
  motivo: string | null;
  /** Diff antes/después; nutre el detalle visible del cambio de usuario. */
  cambios: Record<string, { antes: unknown; despues: unknown }> | null;
}
