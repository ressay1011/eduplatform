/**
 * EnlacesRecuperacionService — emisión y canje de enlaces mágicos.
 *
 * El token en claro solo existe en memoria y viaja en el correo. En BD queda
 * SHA-256, la expiración y el uso. No hay contraseñas temporales en este flujo.
 */
import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PasswordService } from '../auth/password.service';
import type { EnlaceRecuperacion } from '@eduplatform/types';
import { env } from '../../config/env';
import { EmailService } from '../../shared/email.service';
import { RecuperacionRepository, type EnlaceConsumidoRow } from './recuperacion.repository';

const TTL_MS = 30 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class EnlacesRecuperacionService {
  constructor(
    private readonly repo: RecuperacionRepository,
    private readonly email: EmailService,
    private readonly passwords: PasswordService,
  ) {}

  /** Emite un enlace, invalida los anteriores y, si hay correo, lo envía. */
  async crear(datos: {
    colegioId: string;
    usuarioId: string;
    usuario: string;
    emailContacto: string | null;
    solicitudId?: string | null;
    /** El reset administrativo cierra las sesiones vivas de inmediato. */
    revocarSesiones?: boolean;
    /** El reset administrativo invalida la contraseña anterior hasta usar el enlace. */
    invalidarPassword?: boolean;
  }): Promise<EnlaceRecuperacion> {
    const token = randomBytes(32).toString('base64url');
    const expiraEn = new Date(Date.now() + TTL_MS);
    const passwordHash =
      datos.invalidarPassword === true
        ? await this.passwords.hash(randomBytes(32).toString('base64url'))
        : null;
    await this.repo.crearEnlace({
      colegioId: datos.colegioId,
      usuarioId: datos.usuarioId,
      solicitudId: datos.solicitudId ?? null,
      tokenHash: hashToken(token),
      expiraEn,
      revocarSesiones: datos.revocarSesiones ?? false,
      passwordHash,
    });

    const base = env.WEB_URL.replace(/\/+$/, '');
    const enlace = `${base}/recuperar-password?token=${encodeURIComponent(token)}`;
    let enviado = false;
    if (datos.emailContacto !== null && datos.emailContacto.trim() !== '') {
      enviado = await this.email.enviarRecuperacion({
        to: datos.emailContacto,
        enlace,
        usuario: datos.usuario,
      });
    }
    return { enlace, enviado, emailContacto: datos.emailContacto };
  }

  /** Canje atómico; null si el enlace no existe, expiró o ya se usó. */
  async canjear(token: string, passwordHash: string): Promise<EnlaceConsumidoRow | null> {
    return this.repo.usarEnlace(hashToken(token), passwordHash);
  }

  /** Validación barata previa al hash de la contraseña. */
  async esVigente(token: string): Promise<boolean> {
    return this.repo.estaEnlaceVigente(hashToken(token));
  }
}
