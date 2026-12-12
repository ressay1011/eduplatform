/**
 * SessionTokenService — genera y hashea tokens de sesión opacos.
 *
 * El token en claro viaja SOLO al cliente (cookie httpOnly); la BD guarda
 * `sha256(token + pepper)`, y el pepper vive únicamente en el entorno de la
 * API (env.TOKEN_PEPPER). Un dump de la BD no permite reusar sesiones.
 */
import { Injectable } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env';

@Injectable()
export class SessionTokenService {
  /** Token nuevo: 48 bytes aleatorios en base64url (~64 caracteres). */
  generar(): string {
    return randomBytes(48).toString('base64url');
  }

  /** Lo que se persiste y busca en `sesiones.token_hash` (hex de sha256). */
  hash(token: string): string {
    return createHash('sha256')
      .update(token + env.TOKEN_PEPPER)
      .digest('hex');
  }

  /**
   * Token CSRF derivado del token de sesión: no se guarda en BD, cambia con la
   * sesión y no se puede calcular sin el pepper del servidor. Viaja al cliente
   * en el login y en `/auth/me`; el navegador lo devuelve en `x-csrf-token`.
   */
  csrf(token: string): string {
    return createHmac('sha256', env.TOKEN_PEPPER).update(`csrf:${token}`).digest('base64url');
  }

  /** Comparación en tiempo constante del token CSRF esperado y el recibido. */
  csrfValido(esperado: string, recibido: string): boolean {
    const a = Buffer.from(esperado);
    const b = Buffer.from(recibido);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
