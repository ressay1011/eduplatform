/**
 * Documentos y certificados. La plantilla guarda HTML con variables; el
 * certificado emitido lleva un código público para verificar su autenticidad.
 */
import { z } from 'zod';
import { CODIGO_VERIFICACION_RE } from './codigo-verificacion';
import { EstadoCertificado, TipoCertificado } from './entities/enums';

export const TIPOS_CERTIFICADO = Object.values(TipoCertificado) as [
  TipoCertificado,
  ...TipoCertificado[],
];

export interface PlantillaDocumento {
  id: string;
  tipo: TipoCertificado;
  nombre: string;
  contenidoHtml: string;
  activa: boolean;
}

export interface CertificadoEmitido {
  id: string;
  tipo: TipoCertificado;
  estado: EstadoCertificado;
  nombrePlantilla: string;
  estudianteId: string;
  estudianteNombre: string;
  codigoVerificacion: string;
  /** Folio automático `AAAA-000001`, único por colegio. */
  consecutivo: string;
  fechaGeneracion: string;
  pdfUrl: string | null;
}

export interface CertificadoVerificacionBase {
  estado: EstadoCertificado;
  codigo: string;
  tipo: TipoCertificado;
  nombre: string;
  /** Nombre oficial para la página pública. */
  colegio: string;
  /** Nombre corto para resúmenes (modal del login). */
  colegioCorto: string;
  fechaGeneracion: string;
  /** Folio automático `AAAA-000001`, único por colegio. */
  consecutivo: string;
  fechaAnulacion: string | null;
}

export interface CertificadoVerificacionVigente extends CertificadoVerificacionBase {
  valido: true;
  estado: 'VIGENTE';
  estudiante: string;
  /** Enmascarado en el API: `CC ***4567`; null si el estudiante no lo tiene. */
  documento: string | null;
  fechaAnulacion: null;
}

/** La anulación retira el documento del ámbito público: sin datos del estudiante. */
export interface CertificadoVerificacionAnulado extends CertificadoVerificacionBase {
  valido: false;
  estado: 'ANULADO';
  fechaAnulacion: string | null;
}

export type CertificadoVerificacion =
  CertificadoVerificacionVigente | CertificadoVerificacionAnulado;

export interface CertificadoDetalle {
  id: string;
  tipo: TipoCertificado;
  estado: EstadoCertificado;
  nombrePlantilla: string;
  contenidoHtml: string;
  colegio: string;
  estudiante: string;
  codigoVerificacion: string;
  /** Folio automático `AAAA-000001`, único por colegio. */
  consecutivo: string;
  fechaGeneracion: string;
  pdfUrl: string | null;
}

export const CrearPlantillaSchema = z.object({
  tipo: z.enum(TIPOS_CERTIFICADO),
  nombre: z.string().trim().min(3).max(120),
  contenidoHtml: z.string().trim().min(20).max(20000),
  activa: z.boolean().default(true),
});
export type CrearPlantillaRequest = z.input<typeof CrearPlantillaSchema>;

/**
 * Código de verificación que llega por la URL pública. Se valida en el borde:
 * un código truncado, con espacios o de otra longitud no debe llegar a la
 * consulta cross-tenant (y en la web ni siquiera genera la petición).
 */
export const CodigoVerificacionSchema = z
  .string()
  .trim()
  .regex(CODIGO_VERIFICACION_RE, 'Código de verificación inválido');

export const EmitirCertificadoSchema = z.object({
  estudianteId: z.uuid('Estudiante inválido'),
  plantillaId: z.uuid('Plantilla inválida'),
  anioLectivoId: z.uuid('Año inválido').optional(),
});
export type EmitirCertificadoRequest = z.input<typeof EmitirCertificadoSchema>;

/** La anulación es irreversible y exige explicar el motivo (queda en auditoría). */
export const AnularCertificadoSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(5, 'Explica el motivo de la anulación')
    .max(300, 'El motivo no puede superar 300 caracteres'),
});
export type AnularCertificadoRequest = z.input<typeof AnularCertificadoSchema>;

export const ListarCertificadosQuerySchema = z.object({
  estudianteId: z.uuid('Estudiante inválido').optional(),
});
export type ListarCertificadosQuery = z.output<typeof ListarCertificadosQuerySchema>;
