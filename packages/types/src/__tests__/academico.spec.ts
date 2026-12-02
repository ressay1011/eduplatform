/** Contratos de Académico, Calificaciones y Documentos. */
import { describe, expect, it } from 'vitest';
import {
  CrearAnioSchema,
  CrearBloqueSchema,
  CrearGrupoSchema,
  GuardarNotasSchema,
  EmitirCertificadoSchema,
  ListarHorariosQuerySchema,
} from '../index';

describe('contratos académicos', () => {
  it('normaliza la letra del grupo a mayúscula', () => {
    const datos = CrearGrupoSchema.parse({
      sedeId: '11111111-1111-4111-8111-111111111111',
      gradoId: '22222222-2222-4222-8222-222222222222',
      letra: 'b',
      jornada: 'MANANA',
    });
    expect(datos.letra).toBe('B');
  });

  it('no admite FIN_SEMANA en un bloque de horario', () => {
    const resultado = CrearBloqueSchema.safeParse({
      jornada: 'FIN_SEMANA',
      diaSemana: 1,
      numeroBloque: 1,
      horaInicio: '07:00',
      horaFin: '08:30',
    });
    expect(resultado.success).toBe(false);
  });

  it('valida el formato de las fechas del año', () => {
    const resultado = CrearAnioSchema.safeParse({
      anio: 2026,
      fechaInicio: '2026/11/30',
      fechaFin: '2026-11-30',
    });
    expect(resultado.success).toBe(false);
  });

  it('acepta una nota nula para dejar la casilla vacía', () => {
    const datos = GuardarNotasSchema.parse({
      periodoId: '33333333-3333-4333-8333-333333333333',
      notas: [
        {
          evaluacionId: '44444444-4444-4444-8444-444444444444',
          estudianteId: '55555555-5555-4555-8555-555555555555',
          nota: null,
        },
      ],
    });
    expect(datos.notas[0]?.nota).toBeNull();
  });

  it('exige un código de estudiante en la emisión de certificados', () => {
    const resultado = EmitirCertificadoSchema.safeParse({
      plantillaId: '66666666-6666-4666-8666-666666666666',
    });
    expect(resultado.success).toBe(false);
  });

  it('el filtro de horarios acepta grupo o docente, ambos opcionales', () => {
    expect(ListarHorariosQuerySchema.parse({})).toEqual({});
    expect(
      ListarHorariosQuerySchema.parse({
        grupoId: '77777777-7777-4777-8777-777777777777',
      }),
    ).toEqual({ grupoId: '77777777-7777-4777-8777-777777777777' });
  });
});
