/**
 * Tests del cliente HTTP — fetch mockeado (el contrato real de la API ya
 * está cubierto por los e2e de apps/api; aquí se valida el comportamiento
 * del cliente: contrato exitoso, errores con código y fallo de red).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  buscarColegioDane,
  crearMatricula,
  getContextoColegio,
  importarMatriculas,
  iniciarSesion,
  listarCursosMatricula,
  listarMatriculas,
  listarUsuarios,
  restablecerConToken,
  retirarMatricula,
} from '../api';

const fetchMock = vi.fn();

function respuesta(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('lib/api', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('devuelve data cuando la respuesta cumple el contrato', async () => {
    fetchMock.mockResolvedValue(
      respuesta(200, { success: true, data: { nombre: 'Colegio Norte' } }),
    );
    await expect(getContextoColegio('colegio-norte')).resolves.toEqual({ nombre: 'Colegio Norte' });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/contexto-colegio?codigo=colegio-norte'),
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('lanza ApiError con el código del contrato en 4xx', async () => {
    fetchMock.mockResolvedValue(
      respuesta(401, {
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Usuario o contraseña incorrectos' },
      }),
    );
    const fallo = await iniciarSesion({ usuario: 'a@b.co', password: 'x' }).catch(
      (err: unknown) => err,
    );
    expect(fallo).toBeInstanceOf(ApiError);
    expect(fallo).toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
  });

  it('el login sin pista no envía header (el colegio sale del código del usuario)', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { success: true, data: { sessionToken: 't' } }));
    await iniciarSesion({
      usuario: 'a@colegio-sur.edu.co',
      password: 'Clave1234',
      rememberMe: false,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/login'),
      expect.objectContaining({
        body: JSON.stringify({
          usuario: 'a@colegio-sur.edu.co',
          password: 'Clave1234',
          rememberMe: false,
        }),
      }),
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty('X-Colegio-Subdominio');
  });

  it('guarda el token CSRF del login y lo manda al mutar', async () => {
    fetchMock.mockResolvedValueOnce(
      respuesta(200, {
        success: true,
        data: { tipo: 'colegio', csrfToken: 'csrf-de-prueba' },
      }),
    );
    fetchMock.mockResolvedValueOnce(respuesta(201, { success: true, data: { id: 'm1' } }));

    await iniciarSesion({ usuario: 'a@colegio-sur.edu.co', password: 'Clave1234' });
    await crearMatricula({ estudianteId: 'e1', cursoId: 'c1' });

    const llamada = fetchMock.mock.calls.at(-1);
    const headers = (llamada?.[1] as { headers?: Record<string, string> } | undefined)?.headers;
    expect(headers).toMatchObject({ 'x-csrf-token': 'csrf-de-prueba' });
  });

  it('el canje público no pide token CSRF ni consulta /auth/me', async () => {
    fetchMock.mockResolvedValueOnce(respuesta(200, { success: true, data: { actualizada: true } }));

    await restablecerConToken({ token: 'token-publico-de-prueba', passwordNueva: 'Clave1234!' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/recuperar-password'),
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/auth/me'))).toBe(false);
  });

  it('lanza NETWORK_ERROR si fetch rechaza (API caída)', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const fallo = await getContextoColegio('demo').catch((err: unknown) => err);
    expect(fallo).toBeInstanceOf(ApiError);
    expect(fallo).toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });

  it('lanza INTERNAL_ERROR si el cuerpo no cumple el contrato', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { raro: true }));
    const fallo = await getContextoColegio('demo').catch((err: unknown) => err);
    expect(fallo).toBeInstanceOf(ApiError);
    expect(fallo).toMatchObject({ code: 'INTERNAL_ERROR' });
  });

  it('listarUsuarios arma la query con búsqueda, estado y paginación', async () => {
    fetchMock.mockResolvedValue(
      respuesta(200, { success: true, data: { items: [], total: 0, page: 2, limit: 10 } }),
    );
    await listarUsuarios({ q: 'maría lópez', estado: 'activo', page: 2, limit: 10 });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/usuarios?q=mar%C3%ADa+l%C3%B3pez&estado=activo&page=2&limit=10'),
      expect.anything(),
    );
  });

  describe('matrículas', () => {
    it('lista cursos y matrículas con sus filtros', async () => {
      fetchMock.mockImplementation(async () => respuesta(200, { success: true, data: [] }));
      await listarCursosMatricula();
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining('/matriculas/cursos'),
        expect.objectContaining({ method: 'GET' }),
      );

      fetchMock.mockImplementation(async () =>
        respuesta(200, { success: true, data: { items: [], total: 0, page: 1, limit: 50 } }),
      );
      await listarMatriculas({ cursoId: 'c1', anioLectivoId: 'a1', q: 'ana', page: 1, limit: 50 });
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining('/matriculas?cursoId=c1&anioLectivoId=a1&q=ana&page=1&limit=50'),
        expect.anything(),
      );

      // Sin filtros la ruta va limpia (no agrega `?`).
      await listarMatriculas({});
      expect(fetchMock.mock.calls.at(-1)?.[0]).toMatch(/\/matriculas$/);
    });

    it('crea, importa y retira con el método y el cuerpo correctos', async () => {
      fetchMock.mockResolvedValue(respuesta(201, { success: true, data: { id: 'm1' } }));
      await expect(crearMatricula({ estudianteId: 'e1', cursoId: 'c1' })).resolves.toEqual({
        id: 'm1',
      });
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining('/matriculas'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ estudianteId: 'e1', cursoId: 'c1' }),
        }),
      );

      fetchMock.mockResolvedValue(
        respuesta(200, { success: true, data: { creadas: 1, errores: [] } }),
      );
      const fila = {
        documento: '1098765432',
        sede: 'Sede Principal',
        grado: '6',
        letra: 'A',
        jornada: 'Mañana',
      };
      await expect(importarMatriculas({ filas: [fila] })).resolves.toEqual({
        creadas: 1,
        errores: [],
      });
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining('/matriculas/importar'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ filas: [fila] }),
        }),
      );

      fetchMock.mockResolvedValue(respuesta(200, { success: true, data: { id: 'm1' } }));
      await expect(retirarMatricula('m1')).resolves.toEqual({ id: 'm1' });
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringContaining('/matriculas/m1'),
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  it('buscarColegioDane completa las listas que una API anterior no manda', async () => {
    // La web (Vercel) y la API (Render) se despliegan por separado: una web
    // nueva puede recibir el JSON viejo, sin `sedesMen` ni `jornadas`.
    fetchMock.mockResolvedValue(
      respuesta(200, {
        success: true,
        data: {
          codigoDane: '147555000295',
          anio: 2025,
          nombre: 'INSTITUCION EDUCATIVA TECNICA DEPARTAMENTAL JUANA ARIAS DE BENAVIDES',
          municipio: 'Plato',
          departamento: 'Magdalena',
          direccion: null,
          telefono: null,
          email: null,
          calendario: 'A',
          sector: 'OFICIAL',
          caracter: null,
          rector: null,
          matricula: 3748,
          sedes: 7,
        },
      }),
    );

    const datos = await buscarColegioDane('147555000295');

    expect(datos.jornadas).toEqual([]);
    expect(datos.sedesMen).toEqual([]);
    expect(datos.codigoDane).toBe('147555000295');
  });
});
