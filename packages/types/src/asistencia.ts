/**
 * Asistencia diaria — lista por grupo y fecha. La tabla existente es opcional
 * por colegio; el módulo respeta el permiso y el estado de cada estudiante.
 */
import { z } from 'zod';
import { EstadoAsistencia } from './entities/enums';

export const ESTADOS_ASISTENCIA = Object.values(EstadoAsistencia) as [
  EstadoAsistencia,
  ...EstadoAsistencia[],
];

export interface FilaAsistencia {
  estudianteId: string;
  nombres: string;
  apellidos: string;
  numeroDocumento: string;
  estado: EstadoAsistencia | null;
}

export interface ResumenAsistencia {
  total: number;
  presentes: number;
  ausentes: number;
  justificados: number;
  tarde: number;
  sinRegistrar: number;
}

export interface PlanillaAsistencia {
  grupoId: string;
  grupoNombre: string;
  fecha: string;
  estudiantes: FilaAsistencia[];
  resumen: ResumenAsistencia;
}

export const ConsultarAsistenciaSchema = z.object({
  grupoId: z.uuid('Grupo inválido'),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'),
});
export type ConsultarAsistenciaQuery = z.output<typeof ConsultarAsistenciaSchema>;

export const GuardarAsistenciaSchema = z.object({
  grupoId: z.uuid('Grupo inválido'),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida'),
  registros: z
    .array(
      z.object({
        estudianteId: z.uuid('Estudiante inválido'),
        estado: z.enum(ESTADOS_ASISTENCIA),
      }),
    )
    .min(1)
    .max(300),
});
export type GuardarAsistenciaRequest = z.output<typeof GuardarAsistenciaSchema>;
