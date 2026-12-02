/**
 * EmailService — envío transaccional mínimo por Resend.
 *
 * La clave vive en el entorno (o, solo en desarrollo, en
 * `~/.eduplatform/Resend_Api.txt`). Nunca se loguea la clave, el destinatario
 * completo ni el token del enlace: solo el id de Resend o el estado HTTP si
 * falla. Sin configuración, devuelve `false` para que el flujo de recuperación
 * deje la solicitud en la cola de emergencia.
 */
import { Injectable, Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { env } from '../config/env';

export interface CorreoRecuperacion {
  to: string;
  enlace: string;
  usuario: string;
}

interface RespuestaResend {
  id?: string;
}

function escaparHtml(texto: string): string {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  get configurado(): boolean {
    return this.apiKey() !== undefined && env.RESEND_FROM !== undefined;
  }

  /**
   * En desarrollo la clave puede vivir en `~/.eduplatform/Resend_Api.txt`
   * (0600) en vez de duplicarse en `.env`. En producción solo cuenta el entorno.
   */
  private apiKey(): string | undefined {
    if (env.RESEND_API_KEY !== undefined) return env.RESEND_API_KEY;
    if (env.NODE_ENV !== 'development') return undefined;
    const ruta =
      process.env['RESEND_KEY_FILE'] ?? join(homedir(), '.eduplatform', 'Resend_Api.txt');
    try {
      const clave = readFileSync(ruta, 'utf8').trim();
      return clave.length >= 10 ? clave : undefined;
    } catch {
      return undefined;
    }
  }

  /** Envía el enlace; `false` significa que la cola manual debe atenderlo. */
  async enviarRecuperacion(correo: CorreoRecuperacion): Promise<boolean> {
    if (!this.configurado) {
      this.logger.warn('Resend no configurado; la recuperación queda en la cola manual');
      return false;
    }

    const usuario = escaparHtml(correo.usuario);
    const enlace = escaparHtml(correo.enlace);
    const html = [
      '<div style="font-family:Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1b1b1f">',
      '<h2 style="font-weight:500">Recupera tu acceso a EduPlatform</h2>',
      '<p>Recibimos una solicitud para restablecer la contraseña de <strong>',
      usuario,
      '</strong>.</p>',
      '<p><a href="',
      enlace,
      '" style="display:inline-block;padding:12px 20px;border-radius:24px;background:#3157d5;color:#fff;text-decoration:none">Crear una contraseña nueva</a></p>',
      '<p>El enlace vence en 30 minutos y solo se puede usar una vez. Si no fuiste tú, ignora este correo.</p>',
      '<p style="color:#5f6368;font-size:13px">EduPlatform no te pedirá tu contraseña por correo.</p>',
      '</div>',
    ].join('');

    try {
      const respuesta = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey() ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.RESEND_FROM,
          to: [correo.to],
          subject: 'Recupera tu acceso a EduPlatform',
          html,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!respuesta.ok) {
        this.logger.error(`Resend rechazó el envío (HTTP ${respuesta.status})`);
        return false;
      }
      const cuerpo = (await respuesta.json()) as RespuestaResend;
      this.logger.log(`Correo de recuperación enviado${cuerpo.id ? ` (${cuerpo.id})` : ''}`);
      return true;
    } catch (err) {
      this.logger.error(
        `No se pudo enviar el correo de recuperación: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }
}
