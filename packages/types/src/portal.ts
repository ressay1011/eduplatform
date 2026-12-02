/**
 * Portal del estudiante y del acudiente. El backend solo devuelve los
 * estudiantes vinculados a la sesión (estudiante 1:1 o acudiente N:M).
 */
import { z } from 'zod';
import type { HorarioAcademico, PeriodoAcademico } from './academico';
import type { NotaConsulta } from './calificaciones';
import { EstadoAsistencia, NivelDesempeno, TipoCertificado } from './entities/enums';

export interface EstudiantePortal {
  id: string;
  nombres: string;
  apellidos: string;
  codigoMatricula: string;
  estado: string;
  grupoId: string | null;
  grupoNombre: string | null;
  sedeNombre: string | null;
  jornada: string | null;
}

export interface AsistenciaPortal {
  fecha: string;
  estado: EstadoAsistencia;
  observacion: string | null;
}

export interface CertificadoPortal {
  id: string;
  tipo: TipoCertificado;
  nombre: string;
  codigoVerificacion: string;
  fechaGeneracion: string;
  pdfUrl: string | null;
}

export interface ResumenPortal {
  estudiante: EstudiantePortal;
  periodo: PeriodoAcademico | null;
  periodos: PeriodoAcademico[];
  notas: NotaConsulta[];
  promedio: number | null;
  nivel: NivelDesempeno | null;
  horario: HorarioAcademico[];
  asistencia: AsistenciaPortal[];
  certificados: CertificadoPortal[];
}

export const ResumenPortalQuerySchema = z.object({
  estudianteId: z.uuid('Estudiante inválido'),
  periodoId: z.uuid('Período inválido').optional(),
});
export type ResumenPortalQuery = z.output<typeof ResumenPortalQuerySchema>;
