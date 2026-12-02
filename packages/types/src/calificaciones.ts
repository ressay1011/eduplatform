/**
 * Contratos de Calificaciones — evaluaciones, planilla y cierre de período.
 * La nota final y el nivel de desempeño los calcula el cierre; mientras el
 * período está abierto, la planilla se guarda parcialmente.
 */
import { z } from 'zod';
import type { CargaAcademica, PeriodoAcademico } from './academico';
import { NivelDesempeno } from './entities/enums';

export interface EvaluacionCalificacion {
  id: string;
  nombre: string;
  porcentaje: number;
  fecha: string | null;
  descripcion: string | null;
}

export interface FilaPlanilla {
  estudianteId: string;
  nombres: string;
  apellidos: string;
  numeroDocumento: string;
  /** notas[evaluacionId] = nota o null (sin calificar). */
  notas: Record<string, number | null>;
}

export interface PlanillaCalificacion {
  carga: CargaAcademica;
  periodo: PeriodoAcademico;
  evaluaciones: EvaluacionCalificacion[];
  estudiantes: FilaPlanilla[];
}

export const CrearEvaluacionSchema = z.object({
  periodoId: z.uuid('Período inválido'),
  nombre: z.string().trim().min(2, 'Mínimo 2 caracteres').max(100),
  porcentaje: z.number().int().min(0).max(100),
  fecha: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida')
    .optional(),
  descripcion: z.string().trim().max(300).optional(),
});
export type CrearEvaluacionRequest = z.input<typeof CrearEvaluacionSchema>;

export const ActualizarEvaluacionSchema = z
  .object({
    nombre: z.string().trim().min(2).max(100).optional(),
    porcentaje: z.number().int().min(0).max(100).optional(),
    fecha: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida')
      .nullable()
      .optional(),
    descripcion: z.string().trim().max(300).nullable().optional(),
  })
  .refine((datos) => Object.keys(datos).length > 0, {
    message: 'Envía al menos un campo',
    path: [],
  });
export type ActualizarEvaluacionRequest = z.input<typeof ActualizarEvaluacionSchema>;

export const GuardarNotasSchema = z.object({
  periodoId: z.uuid('Período inválido'),
  notas: z
    .array(
      z.object({
        evaluacionId: z.uuid('Evaluación inválida'),
        estudianteId: z.uuid('Estudiante inválido'),
        nota: z.number().min(0).max(100).nullable(),
      }),
    )
    .min(1)
    .max(3000),
});
export type GuardarNotasRequest = z.input<typeof GuardarNotasSchema>;

export const ConsultaNotasQuerySchema = z.object({
  grupoId: z.uuid('Grupo inválido'),
  periodoId: z.uuid('Período inválido'),
});
export type ConsultaNotasQuery = z.output<typeof ConsultaNotasQuerySchema>;

export const CerrarPeriodoSchema = z.object({
  periodoId: z.uuid('Período inválido'),
  grupoId: z.uuid('Grupo inválido'),
});
export type CerrarPeriodoRequest = z.output<typeof CerrarPeriodoSchema>;

export const ReabrirPeriodoSchema = z.object({
  periodoId: z.uuid('Período inválido'),
});
export type ReabrirPeriodoRequest = z.output<typeof ReabrirPeriodoSchema>;

export interface NotaConsulta {
  estudianteId: string;
  nombres: string;
  apellidos: string;
  areaId: string;
  areaNombre: string;
  asignaturaId: string | null;
  asignaturaNombre: string | null;
  notaFinal: number | null;
  nivelDesempeno: NivelDesempeno | null;
  fallas: number;
}

export interface ResultadoCierre {
  periodoId: string;
  estudiantes: number;
  notas: number;
  sinCalificar: number;
}
