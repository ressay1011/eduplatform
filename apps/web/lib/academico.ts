/**
 * Clientes de los módulos nuevos. Todos pasan por `pedirApi` para conservar
 * CSRF, credenciales y el contrato `ApiResponse`.
 */
import type {
  ActualizarEvaluacionRequest,
  ActualizarPeriodoRequest,
  AnioAcademico,
  AsignaturaAcademica,
  AulaAcademica,
  AuditoriaEntrada,
  BloqueAcademico,
  CargaAcademica,
  CertificadoDetalle,
  CertificadoEmitido,
  CertificadoVerificacion,
  CrearAnioRequest,
  CrearAreaRequest,
  CrearAsignaturaRequest,
  CrearAulaRequest,
  CrearBloqueRequest,
  CrearCargaRequest,
  CrearEvaluacionRequest,
  CrearGrupoRequest,
  CrearHorarioRequest,
  CrearPeriodoRequest,
  CrearPlantillaRequest,
  EmitirCertificadoRequest,
  EstudiantePortal,
  EvaluacionCalificacion,
  GuardarNotasRequest,
  HorarioAcademico,
  NotaConsulta,
  PanelResumen,
  PanoramaAcademico,
  PlanillaAsistencia,
  GuardarAsistenciaRequest,
  PeriodoAcademico,
  PlanillaCalificacion,
  PlantillaDocumento,
  ResumenPortal,
  ResultadoCierre,
} from '@eduplatform/types';
import { pedirApi } from './api';

export function getPanorama(): Promise<PanoramaAcademico> {
  return pedirApi('/academico/panorama');
}

export function getEstructura(): Promise<PanoramaAcademico> {
  return pedirApi('/academico/estructura');
}

export function crearArea(dto: CrearAreaRequest): Promise<{ id: string }> {
  return pedirApi('/academico/areas', { method: 'POST', body: dto });
}

export function crearAsignatura(dto: CrearAsignaturaRequest): Promise<{ id: string }> {
  return pedirApi('/academico/asignaturas', { method: 'POST', body: dto });
}

export function crearGrupo(dto: CrearGrupoRequest): Promise<{ id: string }> {
  return pedirApi('/academico/grupos', { method: 'POST', body: dto });
}

export function crearCarga(dto: CrearCargaRequest): Promise<{ id: string }> {
  return pedirApi('/academico/cargas', { method: 'POST', body: dto });
}

export function crearAula(dto: CrearAulaRequest): Promise<{ id: string }> {
  return pedirApi('/academico/aulas', { method: 'POST', body: dto });
}

export function crearBloque(dto: CrearBloqueRequest): Promise<{ id: string }> {
  return pedirApi('/academico/bloques', { method: 'POST', body: dto });
}

export function crearAnio(dto: CrearAnioRequest): Promise<AnioAcademico> {
  return pedirApi('/academico/anios', { method: 'POST', body: dto });
}

export function crearPeriodo(dto: CrearPeriodoRequest): Promise<PeriodoAcademico> {
  return pedirApi('/academico/periodos', { method: 'POST', body: dto });
}

export function activarAnio(id: string): Promise<{ id: string }> {
  return pedirApi(`/academico/anios/${encodeURIComponent(id)}/activar`, { method: 'POST' });
}

export interface AsignaturaForm extends AsignaturaAcademica {
  areaNombre: string;
}

export function actualizarPeriodo(
  id: string,
  dto: ActualizarPeriodoRequest,
): Promise<{ id: string }> {
  return pedirApi(`/academico/periodos/${encodeURIComponent(id)}`, { method: 'PATCH', body: dto });
}

export function eliminarGrupo(id: string): Promise<{ id: string }> {
  return pedirApi(`/academico/grupos/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function eliminarCarga(id: string): Promise<{ id: string }> {
  return pedirApi(`/academico/cargas/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function eliminarArea(id: string): Promise<{ id: string }> {
  return pedirApi(`/academico/areas/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function eliminarAsignatura(id: string): Promise<{ id: string }> {
  return pedirApi(`/academico/asignaturas/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function eliminarAula(id: string): Promise<{ id: string }> {
  return pedirApi(`/academico/aulas/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function eliminarBloque(id: string): Promise<{ id: string }> {
  return pedirApi(`/academico/bloques/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function getAsistencia(grupoId: string, fecha: string): Promise<PlanillaAsistencia> {
  return pedirApi(
    `/asistencia?grupoId=${encodeURIComponent(grupoId)}&fecha=${encodeURIComponent(fecha)}`,
  );
}

export function guardarAsistencia(dto: GuardarAsistenciaRequest): Promise<{ guardadas: number }> {
  return pedirApi('/asistencia', { method: 'PUT', body: dto });
}

export function listarHorarios(filtros: { grupoId?: string; docenteId?: string } = {}) {
  const query = new URLSearchParams();
  if (filtros.grupoId !== undefined) query.set('grupoId', filtros.grupoId);
  if (filtros.docenteId !== undefined) query.set('docenteId', filtros.docenteId);
  const sufijo = query.toString();
  return pedirApi<HorarioAcademico[]>(`/horarios${sufijo === '' ? '' : `?${sufijo}`}`);
}

export function crearHorario(dto: CrearHorarioRequest): Promise<{ id: string }> {
  return pedirApi('/horarios', { method: 'POST', body: dto });
}

export function eliminarHorario(id: string): Promise<{ id: string }> {
  return pedirApi(`/horarios/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function getCargasCalificacion(): Promise<CargaAcademica[]> {
  return pedirApi('/calificaciones/cargas');
}

export function getPeriodosCarga(cargaId: string): Promise<PeriodoAcademico[]> {
  return pedirApi(`/calificaciones/cargas/${encodeURIComponent(cargaId)}/periodos`);
}

export function getPlanilla(cargaId: string, periodoId: string): Promise<PlanillaCalificacion> {
  return pedirApi(
    `/calificaciones/cargas/${encodeURIComponent(cargaId)}/planilla?periodoId=${encodeURIComponent(periodoId)}`,
  );
}

export function crearEvaluacion(
  cargaId: string,
  dto: CrearEvaluacionRequest,
): Promise<{ id: string }> {
  return pedirApi(`/calificaciones/cargas/${encodeURIComponent(cargaId)}/evaluaciones`, {
    method: 'POST',
    body: dto,
  });
}

export function actualizarEvaluacion(
  id: string,
  dto: ActualizarEvaluacionRequest,
): Promise<{ id: string }> {
  return pedirApi(`/calificaciones/evaluaciones/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: dto,
  });
}

export function eliminarEvaluacion(id: string): Promise<{ id: string }> {
  return pedirApi(`/calificaciones/evaluaciones/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function guardarNotas(
  cargaId: string,
  dto: GuardarNotasRequest,
): Promise<{ guardadas: number }> {
  return pedirApi(`/calificaciones/cargas/${encodeURIComponent(cargaId)}/notas`, {
    method: 'PUT',
    body: dto,
  });
}

export function getConsultaNotas(grupoId: string, periodoId: string): Promise<NotaConsulta[]> {
  return pedirApi(
    `/calificaciones/consulta?grupoId=${encodeURIComponent(grupoId)}&periodoId=${encodeURIComponent(periodoId)}`,
  );
}

export function cerrarPeriodo(periodoId: string, grupoId: string): Promise<ResultadoCierre> {
  return pedirApi('/calificaciones/cierre', {
    method: 'POST',
    body: { periodoId, grupoId },
  });
}

export function reabrirPeriodo(periodoId: string): Promise<{ id: string }> {
  return pedirApi('/calificaciones/reabrir', {
    method: 'POST',
    body: { periodoId },
  });
}

export function getPortalEstudiantes(): Promise<EstudiantePortal[]> {
  return pedirApi('/portal/estudiantes');
}

export function getPortalResumen(estudianteId: string, periodoId?: string): Promise<ResumenPortal> {
  const query = new URLSearchParams({ estudianteId });
  if (periodoId !== undefined && periodoId !== '') query.set('periodoId', periodoId);
  return pedirApi(`/portal/resumen?${query.toString()}`);
}

export function getPlantillas(): Promise<PlantillaDocumento[]> {
  return pedirApi('/documentos/plantillas');
}

export function crearPlantilla(dto: CrearPlantillaRequest): Promise<{ id: string }> {
  return pedirApi('/documentos/plantillas', { method: 'POST', body: dto });
}

export function emitirCertificado(
  dto: EmitirCertificadoRequest,
): Promise<{ id: string; codigoVerificacion: string; consecutivo: string }> {
  return pedirApi('/documentos/certificados', { method: 'POST', body: dto });
}

export function anularCertificado(
  id: string,
  motivo: string,
): Promise<{ id: string; estado: 'ANULADO' }> {
  return pedirApi(`/documentos/certificados/${encodeURIComponent(id)}/anular`, {
    method: 'POST',
    body: { motivo },
  });
}

export function listarCertificados(estudianteId?: string): Promise<CertificadoEmitido[]> {
  const query =
    estudianteId === undefined ? '' : `?estudianteId=${encodeURIComponent(estudianteId)}`;
  return pedirApi(`/documentos/certificados${query}`);
}

export function getCertificadoDetalle(id: string): Promise<CertificadoDetalle> {
  return pedirApi(`/documentos/certificados/${encodeURIComponent(id)}`);
}

export function verificarCertificado(codigo: string): Promise<CertificadoVerificacion> {
  return pedirApi(`/documentos/verificar/${encodeURIComponent(codigo)}`);
}

export function getPanel(): Promise<PanelResumen> {
  return pedirApi('/panel');
}

export function getAuditoria(): Promise<AuditoriaEntrada[]> {
  return pedirApi('/panel/auditoria');
}

export type {
  AsignaturaAcademica,
  AulaAcademica,
  BloqueAcademico,
  EvaluacionCalificacion,
  NotaConsulta,
  PeriodoAcademico,
};
