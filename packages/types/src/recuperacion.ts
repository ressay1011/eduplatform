/** Contratos de solicitudes de recuperación de contraseña (login público). */
import { z } from 'zod';
import { CambioPasswordSchema, UsuarioSchema } from './auth';

/**
 * Estados de una solicitud:
 *   RECIBIDA   → aceptada sin consultar al usuario (respuesta pública primero)
 *   PENDIENTE  → el usuario existe pero no se pudo enviar el enlace; requiere atención
 *   ENVIADA    → el enlace mágico se envió o se generó para entrega manual
 *   ATENDIDA   → el enlace se usó y la contraseña cambió
 *   CANCELADA  → el admin descartó la solicitud
 *   DESCARTADA → no corresponde a un usuario activo; nunca llega al panel
 */
export const ESTADOS_SOLICITUD_RECUPERACION = [
  'RECIBIDA',
  'PENDIENTE',
  'ENVIADA',
  'ATENDIDA',
  'CANCELADA',
  'DESCARTADA',
] as const;

/** Una solicitud de admin se atiende en plataforma, no en el colegio. */
export const AMBITOS_SOLICITUD_RECUPERACION = ['COLEGIO', 'PLATAFORMA'] as const;
export type AmbitoSolicitudRecuperacion = (typeof AMBITOS_SOLICITUD_RECUPERACION)[number];

export type EstadoSolicitudRecuperacion = (typeof ESTADOS_SOLICITUD_RECUPERACION)[number];

/** POST /auth/solicitud-recuperacion — solo el identificador, nunca la clave. */
export const SolicitudRecuperacionSchema = z
  .object({
    usuario: UsuarioSchema,
  })
  .strict();
export type SolicitudRecuperacionRequest = z.input<typeof SolicitudRecuperacionSchema>;

/** Respuesta genérica: no revela si el usuario existe ni el id de la solicitud. */
export interface SolicitudRecuperacionCreada {
  recibida: true;
}

/** Fila que ve el admin del colegio; solo solicitudes ya resueltas a un usuario. */
export interface SolicitudRecuperacionListado {
  id: string;
  usuarioId: string;
  usuario: string;
  nombres: string;
  apellidos: string;
  creadaEn: string;
}

/** POST /recuperacion/solicitudes/:id/restablecer — enlace mágico de un solo uso. */
export interface EnlaceRecuperacion {
  /** URL completa que se entrega al usuario; el token no se vuelve a mostrar. */
  enlace: string;
  /** `true` si el correo se envió; `false` si toca entregarlo manualmente. */
  enviado: boolean;
  /** Correo de contacto registrado, para que la UI explique el destino. */
  emailContacto: string | null;
}

export type SolicitudRecuperacionAtendida = EnlaceRecuperacion;

/** POST /auth/recuperar-password — canje del enlace por una clave nueva. */
export const RestablecerConTokenSchema = z
  .object({
    token: z.string().trim().min(20, 'Enlace inválido').max(200),
    passwordNueva: CambioPasswordSchema.shape.passwordNueva,
  })
  .strict();
export type RestablecerConTokenRequest = z.input<typeof RestablecerConTokenSchema>;

export interface PasswordRestablecidaPorToken {
  actualizada: true;
}
