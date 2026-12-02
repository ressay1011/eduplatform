/**
 * Forma de las peticiones que mutan estado.
 *
 * Capa 1 de la defensa CSRF (independiente del token): el navegador solo debe
 * poder mandar JSON desde un origen permitido. Un formulario HTML cross-site
 * (`application/x-www-form-urlencoded`) se rechaza antes de tocar el service y
 * un `Origin`/`Referer` no listado se rechaza con 403.
 *
 * La capa 2 (token ligado a la sesión) vive en AuthGuard.
 */
import type { Request } from 'express';
import { ErrorCodes } from '@eduplatform/types';
import { env } from '../config/env';
import { apiError } from './api-error';
import { origenPermitido, origenesPermitidos } from './cors';

const METODOS_QUE_MUTAN = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ORIGENES = origenesPermitidos(env.CORS_ORIGINS);

export function esMetodoQueMuta(metodo: string): boolean {
  return METODOS_QUE_MUTAN.has(metodo.toUpperCase());
}

/** Origen efectivo: `Origin` y, si falta, el origen de `Referer`. */
function origenDe(req: Request): string | undefined {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin !== '') return origin;

  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer !== '') {
    try {
      return new URL(referer).origin;
    } catch {
      return 'null';
    }
  }
  return undefined;
}

/**
 * Valida content-type y origen en métodos que mutan. No exige token: eso lo
 * hace AuthGuard después de resolver la sesión (el login público no tiene
 * sesión todavía).
 */
export function validarFormaDePeticion(req: Request): void {
  if (!esMetodoQueMuta(req.method)) return;

  const origen = origenDe(req);
  if (origen !== undefined && !origenPermitido(origen, ORIGENES)) {
    throw apiError(ErrorCodes.FORBIDDEN, 403, 'Origen no permitido');
  }

  // Un navegador cross-site puede mandar `Sec-Fetch-Site: cross-site` sin
  // Origin en casos raros; si no hay un origen permitido, no hay trato.
  const sitio = req.headers['sec-fetch-site'];
  if (sitio === 'cross-site' && (origen === undefined || !origenPermitido(origen, ORIGENES))) {
    throw apiError(ErrorCodes.FORBIDDEN, 403, 'Origen no permitido');
  }

  const contentType = req.headers['content-type'];
  if (
    typeof contentType === 'string' &&
    contentType !== '' &&
    req.is('application/json') === false
  ) {
    throw apiError(
      ErrorCodes.UNSUPPORTED_MEDIA_TYPE,
      415,
      'Esta API solo acepta application/json en peticiones que cambian datos',
    );
  }
}
