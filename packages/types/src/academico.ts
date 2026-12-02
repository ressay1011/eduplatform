/**
 * Contratos del módulo Académico (año, períodos, grados, grupos, áreas,
 * asignaturas, cargas, aulas y bloques). La estructura fina del colegio se
 * administra aquí; el onboarding solo crea el mínimo inicial.
 */
import { z } from 'zod';
import { EstadoPeriodo, Jornada, TipoBloque } from './entities/enums';

const FECHA_ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe ser AAAA-MM-DD');
const HORA = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'La hora debe ser HH:MM');
const JORNADAS = Object.values(Jornada) as [Jornada, ...Jornada[]];
/** Bloques: el esquema de horarios no admite FIN_SEMANA (solo grupos). */
const JORNADAS_BLOQUE = [
  Jornada.MANANA,
  Jornada.TARDE,
  Jornada.COMPLETA,
  Jornada.UNICA,
  Jornada.NOCTURNA,
] as const;

export interface AnioAcademico {
  id: string;
  anio: number;
  fechaInicio: string;
  fechaFin: string;
  estado: 'CONFIGURACION' | 'ACTIVO' | 'CERRADO';
}

export interface PeriodoAcademico {
  id: string;
  anioLectivoId: string;
  numero: number;
  nombre: string;
  fechaInicio: string;
  fechaFin: string;
  fechaAperturaNotas: string;
  fechaCierreNotas: string;
  estado: EstadoPeriodo;
}

export interface SedeAcademica {
  id: string;
  nombre: string;
  jornadas: Jornada[];
}

export interface GradoAcademico {
  id: string;
  nivel: 'PREESCOLAR' | 'PRIMARIA' | 'BACHILLERATO';
  numero: number;
  nombre: string;
  activo: boolean;
}

export interface GrupoAcademico {
  id: string;
  nombre: string;
  gradoId: string;
  gradoNumero: number;
  gradoNombre: string;
  letra: string;
  jornada: Jornada;
  sedeId: string;
  sedeNombre: string;
  anioLectivoId: string;
  directorGrupoId: string | null;
  directorNombre: string | null;
  cupoMaximo: number | null;
}

export interface AreaAcademica {
  id: string;
  nombre: string;
  obligatoria: boolean;
}

export interface AsignaturaAcademica {
  id: string;
  areaId: string;
  areaNombre: string;
  gradoId: string | null;
  gradoNombre: string | null;
  nombre: string;
  intensidadHoraria: number;
}

export interface DocenteAcademico {
  id: string;
  usuario: string;
  nombre: string;
  rolNombre: string | null;
}

export interface CargaAcademica {
  id: string;
  anioLectivoId: string;
  docenteId: string;
  docenteNombre: string;
  asignaturaId: string;
  asignaturaNombre: string;
  areaId: string;
  areaNombre: string;
  grupoId: string;
  grupoNombre: string;
  sedeNombre: string;
  jornada: Jornada;
}

export interface AulaAcademica {
  id: string;
  nombre: string;
  capacidad: number | null;
  activa: boolean;
}

export interface BloqueAcademico {
  id: string;
  anioLectivoId: string;
  jornada: Jornada;
  diaSemana: number;
  numeroBloque: number;
  horaInicio: string;
  horaFin: string;
  tipo: TipoBloque;
}

export interface PanoramaAcademico {
  anio: AnioAcademico | null;
  periodos: PeriodoAcademico[];
  sedes: SedeAcademica[];
  grados: GradoAcademico[];
  grupos: GrupoAcademico[];
  areas: AreaAcademica[];
  asignaturas: AsignaturaAcademica[];
  docentes: DocenteAcademico[];
  cargas: CargaAcademica[];
  aulas: AulaAcademica[];
  bloques: BloqueAcademico[];
}

export const CrearAreaSchema = z.object({
  nombre: z.string().trim().min(2, 'Mínimo 2 caracteres').max(80),
  obligatoria: z.boolean().default(true),
});
export type CrearAreaRequest = z.input<typeof CrearAreaSchema>;

export const CrearAsignaturaSchema = z.object({
  areaId: z.uuid('Área inválida'),
  gradoId: z.uuid('Grado inválido').optional(),
  nombre: z.string().trim().min(2, 'Mínimo 2 caracteres').max(100),
  intensidadHoraria: z.number().int().min(1).max(40),
});
export type CrearAsignaturaRequest = z.input<typeof CrearAsignaturaSchema>;

export const CrearGrupoSchema = z.object({
  sedeId: z.uuid('Sede inválida'),
  gradoId: z.uuid('Grado inválido'),
  letra: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]$/, 'La letra es una sola mayúscula'),
  jornada: z.enum(JORNADAS),
  directorGrupoId: z.uuid('Director inválido').optional(),
  cupoMaximo: z.number().int().min(1).max(100).optional(),
});
export type CrearGrupoRequest = z.input<typeof CrearGrupoSchema>;

export const CrearCargaSchema = z.object({
  docenteId: z.uuid('Docente inválido'),
  asignaturaId: z.uuid('Asignatura inválida'),
  grupoId: z.uuid('Grupo inválido'),
});
export type CrearCargaRequest = z.input<typeof CrearCargaSchema>;

export const CrearAulaSchema = z.object({
  nombre: z.string().trim().min(1).max(80),
  capacidad: z.number().int().min(1).max(200).optional(),
  activa: z.boolean().default(true),
});
export type CrearAulaRequest = z.input<typeof CrearAulaSchema>;

export const CrearBloqueSchema = z.object({
  jornada: z.enum(JORNADAS_BLOQUE),
  diaSemana: z.number().int().min(1).max(6),
  numeroBloque: z.number().int().min(1).max(20),
  horaInicio: HORA,
  horaFin: HORA,
  tipo: z
    .enum(Object.values(TipoBloque) as [TipoBloque, ...TipoBloque[]])
    .default(TipoBloque.CLASE),
});
export type CrearBloqueRequest = z.input<typeof CrearBloqueSchema>;

export const CrearAnioSchema = z.object({
  anio: z.number().int().min(2000).max(2100),
  fechaInicio: FECHA_ISO,
  fechaFin: FECHA_ISO,
});
export type CrearAnioRequest = z.input<typeof CrearAnioSchema>;

export const CrearPeriodoSchema = z.object({
  numero: z.number().int().min(1).max(4),
  nombre: z.string().trim().min(3).max(40),
  fechaInicio: FECHA_ISO,
  fechaFin: FECHA_ISO,
  fechaAperturaNotas: FECHA_ISO,
  fechaCierreNotas: FECHA_ISO,
});
export type CrearPeriodoRequest = z.input<typeof CrearPeriodoSchema>;

export const ActualizarPeriodoSchema = z
  .object({
    nombre: z.string().trim().min(3).max(40).optional(),
    fechaInicio: FECHA_ISO.optional(),
    fechaFin: FECHA_ISO.optional(),
    fechaAperturaNotas: FECHA_ISO.optional(),
    fechaCierreNotas: FECHA_ISO.optional(),
    estado: z.enum(Object.values(EstadoPeriodo) as [EstadoPeriodo, ...EstadoPeriodo[]]).optional(),
  })
  .refine((datos) => Object.keys(datos).length > 0, {
    message: 'Envía al menos un campo',
    path: [],
  });
export type ActualizarPeriodoRequest = z.output<typeof ActualizarPeriodoSchema>;

export const CrearHorarioSchema = z.object({
  bloqueId: z.uuid('Bloque inválido'),
  grupoId: z.uuid('Grupo inválido'),
  asignaturaId: z.uuid('Asignatura inválida'),
  docenteId: z.uuid('Docente inválido'),
  aulaId: z.uuid('Aula inválida').optional(),
});
export type CrearHorarioRequest = z.input<typeof CrearHorarioSchema>;

export interface HorarioAcademico {
  id: string;
  bloqueId: string;
  diaSemana: number;
  numeroBloque: number;
  horaInicio: string;
  horaFin: string;
  grupoId: string;
  grupoNombre: string;
  asignaturaId: string;
  asignaturaNombre: string;
  docenteId: string;
  docenteNombre: string;
  aulaId: string | null;
  aulaNombre: string | null;
}

export const ListarHorariosQuerySchema = z.object({
  grupoId: z.uuid().optional(),
  docenteId: z.uuid().optional(),
});
export type ListarHorariosQuery = z.output<typeof ListarHorariosQuerySchema>;
