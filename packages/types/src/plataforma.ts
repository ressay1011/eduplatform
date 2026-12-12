/**
 * Contratos de la consola de plataforma (SUPER_ADMIN).
 *
 * El SUPER_ADMIN hace lo mínimo: crea el colegio con su código y su admin,
 * lista colegios con su admin y resetea la contraseña del admin. Nada de
 * personas, estudiantes, personal ni matrículas.
 */
import { z } from 'zod';
import { CodigoColegioSchema, UsuarioSchema } from './auth';
import type { EnlaceRecuperacion } from './recuperacion';
import { EmailContactoSchema } from './usuarios';
import type { EstadoColegio } from './entities/enums';

/** Alta de colegio: código obligatorio; el correo del admin es la recuperación. */
export const CrearColegioPlataformaSchema = z.object({
  codigo: CodigoColegioSchema,
  nombre: z.string().trim().max(160).default(''),
  /** Por defecto `admin@<codigo>`. */
  usuario: UsuarioSchema.optional(),
  /** Correo real del admin; sin él no se pueden enviar enlaces mágicos. */
  emailContacto: EmailContactoSchema,
});
export type CrearColegioPlataforma = z.input<typeof CrearColegioPlataformaSchema>;
export type CrearColegioPlataformaDatos = z.output<typeof CrearColegioPlataformaSchema>;

/** Suspender o reactivar: los dos únicos estados que toca la plataforma. */
export const CambiarEstadoColegioSchema = z.object({
  estado: z.enum(['ACTIVO', 'SUSPENDIDO']),
});
export type CambiarEstadoColegio = z.input<typeof CambiarEstadoColegioSchema>;

export interface AdminColegioPlataforma {
  id: string;
  usuario: string;
  nombres: string;
  apellidos: string;
  emailContacto: string | null;
  activo: boolean;
  /** `true` si `bloqueado_hasta` sigue vigente; la consola deshabilita Desbloquear. */
  bloqueado: boolean;
  debeCambiarPassword: boolean;
  ultimoAcceso: string | null;
}

export interface ColegioPlataforma {
  id: string;
  codigo: string;
  nombre: string;
  estado: EstadoColegio;
  /** Fecha de la solicitud de baja; null si no está pendiente. */
  eliminadoEn: string | null;
  /** Fecha en que se purgará (eliminadoEn + 30 días); null si no aplica. */
  purgaEn: string | null;
  admin: AdminColegioPlataforma | null;
}

/** Días que se conservan los datos de un colegio tras pedir la baja. */
export const DIAS_RETENCION_ELIMINACION = 30;

export interface ListaColegiosPlataforma {
  colegios: ColegioPlataforma[];
}

export interface ColegioCreadoPlataforma {
  colegio: {
    id: string;
    codigo: string;
    nombre: string;
    estado: EstadoColegio;
  };
  admin: AdminColegioPlataforma;
  /** Se muestra UNA vez; el admin debe cambiarla al entrar. */
  passwordTemporal: string;
}

export interface EliminarColegioPlataforma {
  colegio: { id: string; codigo: string };
  estado: 'PENDIENTE_ELIMINACION';
  eliminadoEn: string;
  purgaEn: string;
}

export interface RestaurarColegioPlataforma {
  colegio: { id: string; codigo: string };
  estado: 'ACTIVO';
  restaurado: true;
}

export interface ExportacionColegio {
  generadoEn: string;
  colegio: Record<string, unknown>;
  tablas: Record<string, unknown[]>;
  totales: Record<string, number>;
}

export interface PurgaColegiosPlataforma {
  purgados: Array<{
    id: string;
    codigo: string;
    filas: Record<string, number>;
  }>;
}

/** Reset del admin: enlace mágico de un solo uso, nunca una clave temporal. */
export interface PasswordTemporalPlataforma extends EnlaceRecuperacion {
  usuario: string;
}

/** Resultado de quitar el bloqueo por intentos fallidos al admin. */
export interface DesbloqueoAdminPlataforma {
  usuario: string;
  desbloqueado: boolean;
}

/** Solicitud de recuperación de un admin: se atiende en la consola de plataforma. */
export interface SolicitudRecuperacionAdminPlataforma {
  id: string;
  colegioId: string;
  colegioNombre: string;
  colegioCodigo: string;
  usuarioId: string;
  usuario: string;
  nombres: string;
  apellidos: string;
  emailContacto: string | null;
  creadaEn: string;
}

/** Foto de perfil: data URL acotada; el API valida MIME y bytes reales. */
const FotoPerfilSchema = z
  .string()
  .max(2_800_000)
  .regex(
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/,
    'La foto debe ser JPG, PNG o WebP',
  );

/** Datos que el SUPER_ADMIN puede cambiar de su propio perfil. */
export const ActualizarPerfilPlataformaSchema = z
  .object({
    nombreCompleto: z.string().trim().min(1, 'Escribe tu nombre').max(160),
    email: z.string().trim().toLowerCase().pipe(z.email('Correo inválido').max(254)),
    /** `undefined` conserva la foto actual; `null` la elimina. */
    fotoDataUrl: FotoPerfilSchema.nullable().optional(),
  })
  .strict();
export type ActualizarPerfilPlataforma = z.input<typeof ActualizarPerfilPlataformaSchema>;
export type ActualizarPerfilPlataformaDatos = z.output<typeof ActualizarPerfilPlataformaSchema>;

export interface PerfilPlataformaActualizado {
  nombreCompleto: string;
  email: string;
  fotoUrl: string | null;
}
