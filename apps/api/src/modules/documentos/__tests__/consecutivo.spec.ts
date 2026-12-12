import { describe, expect, it } from 'vitest';
import { siguienteConsecutivo } from '../consecutivo';

describe('siguienteConsecutivo', () => {
  it('empieza en 000001 cuando el colegio no tiene folios del año', () => {
    expect(siguienteConsecutivo(undefined, 2026)).toBe('2026-000001');
  });

  it('incrementa el último folio del año', () => {
    expect(siguienteConsecutivo('2026-000041', 2026)).toBe('2026-000042');
  });

  it('no arrastra un valor corrupto: vuelve a 000001', () => {
    expect(siguienteConsecutivo('2026-XXXXXX', 2026)).toBe('2026-000001');
  });
});
