/**
 * Cliente HTTP del web hacia la API de EduPlatform.
 * - `credentials: 'include'` → la cookie httpOnly de sesión viaja en cada request.
 * - Errores: ApiError con el contrato {success:false, error:{code,message}}.
 */
import type {
  ActualizarRolRequest,
  ActualizarUsuarioRequest,
  ActualizarPerfilPlataforma,
  ApiResponse,
  ContextoColegioPublico,
  CrearRolRequest,
  CrearUsuarioRequest,
  ColegioDane,
  ColegioOnboardingRequest,
  CrearMatriculaRequest,
  CursoMatricula,
  EstadoOnboarding,
  EstructuraOnboardingRequest,
  ImportarMatriculasRequest,
  ListaMatriculas,
  MatriculaCreada,
  ResultadoImportacionMatriculas,
  ResultadoOnboarding,
  SedeOnboardingRequest,
  ListaPersonas,
  ListaRoles,
  ListaUsuarios,
  LoginRequest,
  LoginResponse,
  PlataformaLoginResponse,
  MeResponse,
  PasswordRestablecida,
  PasswordRestablecidaPorToken,
  PermisoCatalogoItem,
  RestablecerConTokenRequest,
  CambiarEstadoColegio,
  ColegioCreadoPlataforma,
  CrearColegioPlataforma,
  DesbloqueoAdminPlataforma,
  EliminarColegioPlataforma,
  ListaColegiosPlataforma,
  PasswordTemporalPlataforma,
  PerfilPlataformaActualizado,
  RestaurarColegioPlataforma,
  SolicitudRecuperacionAdminPlataforma,
  SolicitudRecuperacionCreada,
  SolicitudRecuperacionListado,
  PersonaAcudiente,
  PersonaEmpleado,
  PersonaEstudiante,
  RolListado,
  UsuarioCreado,
  UsuarioListado,
} from '@eduplatform/types';
import { CSRF_HEADER } from '@eduplatform/types';

const API_URL = process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:4000/api';

/**
 * Token CSRF de la sesión activa. Vive en memoria (no en localStorage) y se
 * renueva desde el login o `/auth/me`; se manda en cada mutación.
 */
let csrfToken: string | null = null;

function guardarCsrf(token: string | undefined): void {
  if (token !== undefined) csrfToken = token;
}

/**
 * Si una mutación llega antes de que `/auth/me` haya hidratado el token (p. ej.
 * recarga directa en una página), se pide la sesión una vez antes de enviarla.
 * Si no hay sesión, la petición original sigue su curso y la API responde 401.
 */
async function asegurarCsrf(): Promise<void> {
  if (csrfToken !== null) return;
  try {
    const sesion = await request<MeResponse>('/auth/me');
    guardarCsrf(sesion.csrfToken);
  } catch {
    // Sin sesión: AuthGuard responderá 401/403 en la petición original.
  }
}

/** Error de la API con el código estándar (ver ErrorCodes en @eduplatform/types). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Opciones públicas para los clientes de módulos nuevos. */
export interface OpcionesApi {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  timeoutMs?: number;
  body?: unknown;
}

/** Punto de entrada para clientes de módulos; mantiene CSRF y errores. */
export function pedirApi<T>(path: string, options: OpcionesApi = {}): Promise<T> {
  return request<T>(path, options);
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /**
   * Tiempo máximo de esta petición, en ms (15 s por defecto). La consulta del
   * código DANE pide más: su parte de sedes es un `$group` que en frío puede
   * tardar >15 s en el portal del MEN.
   */
  timeoutMs?: number;
  body?: unknown;
}

/** Extrae {code,message,details} del cuerpo de error (unknown → tipado). */
function leerError(body: unknown): { code: string; message: string; details?: unknown } | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null;
  const error: unknown = body.error;
  if (typeof error !== 'object' || error === null) return null;
  const code: unknown = Reflect.get(error, 'code');
  const message: unknown = Reflect.get(error, 'message');
  if (typeof code !== 'string' || typeof message !== 'string') return null;
  return { code, message, details: Reflect.get(error, 'details') };
}

/** Rutas públicas que no tienen (ni necesitan) token CSRF. */
const RUTAS_PUBLICAS = new Set([
  '/auth/login',
  '/auth/solicitud-recuperacion',
  '/auth/recuperar-password',
]);

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const metodo = options.method ?? 'GET';
  const muta = metodo !== 'GET';
  // El login y la solicitud pública no tienen sesión: no deben pedir `/me`.
  if (muta && !RUTAS_PUBLICAS.has(path) && csrfToken === null) {
    await asegurarCsrf();
  }

  // Timeout de 15s: un request colgado no debe dejar la UI en "cargando" eterno.
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), options.timeoutMs ?? 15_000);

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: metodo,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(muta && csrfToken !== null ? { [CSRF_HEADER]: csrfToken } : {}),
      },
      signal: controlador.signal,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(0, 'NETWORK_ERROR', 'La solicitud tardó demasiado. Intenta de nuevo.');
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'No se pudo contactar el servidor. Verifica tu conexión.',
    );
  } finally {
    clearTimeout(temporizador);
  }

  const json: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    const error = leerError(json);
    throw new ApiError(
      res.status,
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? 'Error inesperado del servidor.',
      error?.details,
    );
  }

  // SAFETY: el backend garantiza el contrato ApiResponse (probado e2e en la API).
  const envelope = json as ApiResponse<T> | null;
  if (envelope === null || envelope.data === undefined) {
    throw new ApiError(res.status, 'INTERNAL_ERROR', 'Respuesta inesperada del servidor.');
  }
  return envelope.data;
}

/** Contexto público del colegio (respuesta del login unificado). */
export type ContextoConSede = ContextoColegioPublico;

/** Branding público por código de colegio (enlace directo o sufijo del usuario). */
export function getContextoColegio(codigo: string): Promise<ContextoConSede> {
  return request(`/auth/contexto-colegio?codigo=${encodeURIComponent(codigo)}`);
}

/** Clave de caché del contexto por código: la comparten login y branding. */
export function claveCodigo(codigo: string): readonly ['contexto-colegio', string] {
  return ['contexto-colegio', `cod:${codigo.toLowerCase()}`] as const;
}

/** Login de usuario de colegio (guarda la cookie httpOnly y el token CSRF). */
export async function iniciarSesion(
  dto: LoginRequest,
): Promise<LoginResponse | PlataformaLoginResponse> {
  csrfToken = null;
  const respuesta = await request<LoginResponse | PlataformaLoginResponse>('/auth/login', {
    method: 'POST',
    body: dto,
  });
  guardarCsrf(respuesta.csrfToken);
  return respuesta;
}

/** Sesión activa (usuario, colegio, permisos) y token CSRF vigente. */
export async function getSesion(): Promise<MeResponse> {
  const sesion = await request<MeResponse>('/auth/me');
  guardarCsrf(sesion.csrfToken);
  return sesion;
}

/** Cierra la sesión en el servidor y limpia la cookie. */
export async function cerrarSesion(): Promise<{ cerrada: boolean }> {
  const respuesta = await request<{ cerrada: boolean }>('/auth/logout', { method: 'POST' });
  csrfToken = null;
  return respuesta;
}

// ---------------------------------------------------------------------------
// Usuarios del colegio (Personas → Usuarios)
// ---------------------------------------------------------------------------

/** Listado paginado (búsqueda por nombre/correo/documento y estado). */
export function listarUsuarios(params: {
  q?: string | undefined;
  estado?: 'todos' | 'activo' | 'inactivo';
  page?: number;
  limit?: number;
}): Promise<ListaUsuarios> {
  const query = new URLSearchParams();
  if (params.q !== undefined && params.q !== '') query.set('q', params.q);
  if (params.estado !== undefined) query.set('estado', params.estado);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const sufijo = query.toString();
  return request(`/usuarios${sufijo === '' ? '' : `?${sufijo}`}`);
}

/** Catálogo de permisos agrupable por módulo. */
export function catalogoPermisos(): Promise<PermisoCatalogoItem[]> {
  return request('/usuarios/permisos');
}

export function obtenerUsuario(id: string): Promise<UsuarioListado> {
  return request(`/usuarios/${encodeURIComponent(id)}`);
}

/** Crea la cuenta y devuelve la contraseña temporal (una sola vez). */
export function crearUsuario(dto: CrearUsuarioRequest): Promise<UsuarioCreado> {
  return request('/usuarios', { method: 'POST', body: dto });
}

export function actualizarUsuario(
  id: string,
  dto: ActualizarUsuarioRequest,
): Promise<UsuarioListado> {
  return request(`/usuarios/${encodeURIComponent(id)}`, { method: 'PATCH', body: dto });
}

export function establecerPermisos(id: string, permisos: string[]): Promise<UsuarioListado> {
  return request(`/usuarios/${encodeURIComponent(id)}/permisos`, {
    method: 'PUT',
    body: { permisos },
  });
}

/** Nueva contraseña temporal; revoca las sesiones del usuario. */
export function resetearPassword(id: string): Promise<PasswordRestablecida> {
  return request(`/usuarios/${encodeURIComponent(id)}/reset-password`, { method: 'POST' });
}

/**
 * Solicitud pública desde el login. La API responde 202 de forma genérica
 * exista o no la cuenta; el cliente no debe inferir nada del resultado.
 */
export function solicitarRecuperacion(usuario: string): Promise<SolicitudRecuperacionCreada> {
  return request('/auth/solicitud-recuperacion', {
    method: 'POST',
    body: { usuario },
  });
}

/** Cola de solicitudes que ve el admin del colegio. */
export function listarSolicitudesRecuperacion(): Promise<SolicitudRecuperacionListado[]> {
  return request('/recuperacion/solicitudes');
}

/** Restablece la cuenta de una solicitud y devuelve la temporal una vez. */
export function restablecerSolicitudRecuperacion(id: string): Promise<PasswordRestablecida> {
  return request(`/recuperacion/solicitudes/${encodeURIComponent(id)}/restablecer`, {
    method: 'POST',
  });
}

/** Descarta una solicitud sin tocar la cuenta. */
export function descartarSolicitudRecuperacion(id: string): Promise<{ id: string }> {
  return request(`/recuperacion/solicitudes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** Cambio de contraseña (primer login forzado o cambio normal). */
export function restablecerConToken(
  dto: RestablecerConTokenRequest,
): Promise<PasswordRestablecidaPorToken> {
  return request('/auth/recuperar-password', { method: 'POST', body: dto });
}

export function cambiarPassword(dto: {
  passwordNueva: string;
  passwordActual?: string;
}): Promise<{ actualizada: boolean }> {
  return request('/auth/cambiar-password', { method: 'POST', body: dto });
}

// ---------------------------------------------------------------------------
// Plataforma (SUPER_ADMIN)
// ---------------------------------------------------------------------------

export function listarColegiosPlataforma(): Promise<ListaColegiosPlataforma> {
  return request('/plataforma/colegios');
}

export function listarRecuperacionesAdminPlataforma(): Promise<
  SolicitudRecuperacionAdminPlataforma[]
> {
  return request('/plataforma/recuperaciones');
}

export function restablecerRecuperacionAdminPlataforma(
  solicitudId: string,
): Promise<PasswordTemporalPlataforma> {
  return request(`/plataforma/recuperaciones/${encodeURIComponent(solicitudId)}/restablecer`, {
    method: 'POST',
  });
}

export function actualizarPerfilPlataforma(
  dto: ActualizarPerfilPlataforma,
): Promise<PerfilPlataformaActualizado> {
  return request('/plataforma/perfil', { method: 'PATCH', body: dto });
}

export function crearColegioPlataforma(
  dto: CrearColegioPlataforma,
): Promise<ColegioCreadoPlataforma> {
  return request('/plataforma/colegios', { method: 'POST', body: dto });
}

export function resetPasswordAdminPlataforma(
  colegioId: string,
): Promise<PasswordTemporalPlataforma> {
  return request(`/plataforma/colegios/${colegioId}/admin/reset-password`, {
    method: 'POST',
  });
}

export function desbloquearAdminPlataforma(colegioId: string): Promise<DesbloqueoAdminPlataforma> {
  return request(`/plataforma/colegios/${colegioId}/admin/desbloquear`, {
    method: 'POST',
  });
}

export function solicitarBajaColegio(
  colegioId: string,
  codigo: string,
): Promise<EliminarColegioPlataforma> {
  return request(`/plataforma/colegios/${colegioId}?confirmar=${encodeURIComponent(codigo)}`, {
    method: 'DELETE',
  });
}

export function restaurarColegio(colegioId: string): Promise<RestaurarColegioPlataforma> {
  return request(`/plataforma/colegios/${colegioId}/restaurar`, { method: 'POST' });
}

export function cambiarEstadoColegio(
  colegioId: string,
  estado: CambiarEstadoColegio['estado'],
): Promise<ColegioCreadoPlataforma['colegio']> {
  return request(`/plataforma/colegios/${colegioId}/estado`, {
    method: 'PATCH',
    body: { estado },
  });
}

/** La exportación no lleva el sobre {success,data}: es un archivo JSON. */
export async function exportarDatosColegio(colegioId: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/plataforma/colegios/${colegioId}/export`, {
      credentials: 'include',
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'No se pudo contactar el servidor.');
  }
  if (!res.ok) {
    const json: unknown = await res.json().catch(() => null);
    const error = leerError(json);
    throw new ApiError(
      res.status,
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? 'No se pudo exportar el colegio.',
    );
  }
  return res.blob();
}

// ---------------------------------------------------------------------------
// Personas → Roles
// ---------------------------------------------------------------------------

/** Roles del colegio con permisos y personas asignadas. */
export function listarRoles(): Promise<ListaRoles> {
  return request('/roles');
}

/** Sedes del colegio (selector de alcance). */
export function obtenerSedes(): Promise<{ id: string; nombre: string }[]> {
  return request('/roles/sedes');
}

export function crearRol(dto: CrearRolRequest): Promise<RolListado> {
  return request('/roles', { method: 'POST', body: dto });
}

export function actualizarRol(id: string, dto: ActualizarRolRequest): Promise<RolListado> {
  return request(`/roles/${encodeURIComponent(id)}`, { method: 'PATCH', body: dto });
}

export function duplicarRol(id: string): Promise<RolListado> {
  return request(`/roles/${encodeURIComponent(id)}/duplicar`, { method: 'POST' });
}

export function eliminarRol(id: string): Promise<{ id: string }> {
  return request(`/roles/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Personas → listados (Empleados · Estudiantes · Acudientes)
// ---------------------------------------------------------------------------

function queryPersonas(params: { q?: string | undefined; page?: number; limit?: number }): string {
  const query = new URLSearchParams();
  if (params.q !== undefined && params.q !== '') query.set('q', params.q);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const sufijo = query.toString();
  return sufijo === '' ? '' : `?${sufijo}`;
}

export function listarEmpleados(params: {
  q?: string | undefined;
  page?: number;
  limit?: number;
}): Promise<ListaPersonas<PersonaEmpleado>> {
  return request(`/personas/empleados${queryPersonas(params)}`);
}

export function listarEstudiantes(params: {
  q?: string | undefined;
  page?: number;
  limit?: number;
}): Promise<ListaPersonas<PersonaEstudiante>> {
  return request(`/personas/estudiantes${queryPersonas(params)}`);
}

export function listarAcudientes(params: {
  q?: string | undefined;
  page?: number;
  limit?: number;
}): Promise<ListaPersonas<PersonaAcudiente>> {
  return request(`/personas/acudientes${queryPersonas(params)}`);
}

// ── Onboarding (configuración inicial del colegio) ───────────────────────────

/** Estado completo del wizard (una llamada alimenta los 6 pasos). */
export function getOnboarding(): Promise<EstadoOnboarding> {
  return request('/onboarding');
}

/**
 * Paso 1: datos del establecimiento en los datos abiertos del MEN por código
 * DANE. La API puede tardar ~1 s (consulta a datos.gov.co) dentro del timeout
 * global de 15 s; un 404 es «código inexistente», no un fallo de red.
 *
 * Las listas se normalizan aquí, en la frontera: web (Vercel) y API (Render) se
 * despliegan por su cuenta, así que una web nueva puede hablar con una API
 * anterior que no mande `sedesMen` — y `undefined.length` rompía la página al
 * digitar el DANE.
 */
export async function buscarColegioDane(codigo: string): Promise<ColegioDane> {
  const datos = await request<ColegioDane>(`/onboarding/dane/${encodeURIComponent(codigo)}`, {
    // La API espera hasta 20 s la consulta de sedes; el cliente tiene que
    // esperar más que ella, o aborta antes y el aviso sale sin datos útiles.
    timeoutMs: 25_000,
  });
  return { ...datos, jornadas: datos.jornadas ?? [], sedesMen: datos.sedesMen ?? [] };
}

export function guardarColegioOnboarding(dto: ColegioOnboardingRequest): Promise<EstadoOnboarding> {
  return request('/onboarding/colegio', { method: 'PATCH', body: dto });
}

export function guardarSedeOnboarding(dto: SedeOnboardingRequest): Promise<EstadoOnboarding> {
  return request('/onboarding/sedes', { method: 'PUT', body: dto });
}

/** Quita una sede (la API rechaza la última y las que ya tienen cursos). */
export function eliminarSedeOnboarding(id: string): Promise<EstadoOnboarding> {
  return request(`/onboarding/sedes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function generarEstructuraOnboarding(
  dto: EstructuraOnboardingRequest,
): Promise<EstadoOnboarding> {
  return request('/onboarding/estructura', { method: 'POST', body: dto });
}

export function guardarPasoOnboarding(paso: number): Promise<EstadoOnboarding> {
  return request('/onboarding/paso', { method: 'PATCH', body: { paso } });
}

export function finalizarOnboarding(): Promise<ResultadoOnboarding> {
  return request('/onboarding/finalizar', { method: 'POST' });
}

// ── Matrículas ───────────────────────────────────────────────────────────────

/** Cursos del año vigente (resuelven las filas del CSV). */
export function listarCursosMatricula(): Promise<CursoMatricula[]> {
  return request('/matriculas/cursos');
}

/** Listado de matrículas, filtrable por curso y año. */
export function listarMatriculas(params: {
  cursoId?: string | undefined;
  anioLectivoId?: string | undefined;
  q?: string | undefined;
  page?: number;
  limit?: number;
}): Promise<ListaMatriculas> {
  const query = new URLSearchParams();
  if (params.cursoId !== undefined && params.cursoId !== '') query.set('cursoId', params.cursoId);
  if (params.anioLectivoId !== undefined && params.anioLectivoId !== '') {
    query.set('anioLectivoId', params.anioLectivoId);
  }
  if (params.q !== undefined && params.q !== '') query.set('q', params.q);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const sufijo = query.toString();
  return request(`/matriculas${sufijo === '' ? '' : `?${sufijo}`}`);
}

/** Alta individual (el estudiante debe existir en el colegio). */
export function crearMatricula(dto: CrearMatriculaRequest): Promise<MatriculaCreada> {
  return request('/matriculas', { method: 'POST', body: dto });
}

/** Importación del CSV: responde creadas + errores por fila. */
export function importarMatriculas(
  dto: ImportarMatriculasRequest,
): Promise<ResultadoImportacionMatriculas> {
  return request('/matriculas/importar', { method: 'POST', body: dto });
}

/** Baja lógica (estado RETIRADO). */
export function retirarMatricula(id: string): Promise<{ id: string }> {
  return request(`/matriculas/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
