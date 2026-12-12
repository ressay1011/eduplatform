/** Reglas del motivo de anulación: recortado, obligatorio y acotado. */
import { describe, expect, it } from 'vitest';
import { AnularCertificadoSchema } from '../documentos';

describe('AnularCertificadoSchema', () => {
  it('recorta el motivo antes de guardarlo', () => {
    const resultado = AnularCertificadoSchema.parse({ motivo: '  error de emisión  ' });
    expect(resultado.motivo).toBe('error de emisión');
  });

  it('rechaza un motivo vacío o demasiado corto', () => {
    expect(AnularCertificadoSchema.safeParse({ motivo: '   ' }).success).toBe(false);
    expect(AnularCertificadoSchema.safeParse({ motivo: 'mal' }).success).toBe(false);
  });

  it('rechaza un motivo de más de 300 caracteres', () => {
    expect(AnularCertificadoSchema.safeParse({ motivo: 'x'.repeat(301) }).success).toBe(false);
  });

  it('acepta los extremos de 5 y 300 caracteres', () => {
    expect(AnularCertificadoSchema.safeParse({ motivo: 'x'.repeat(5) }).success).toBe(true);
    expect(AnularCertificadoSchema.safeParse({ motivo: 'x'.repeat(300) }).success).toBe(true);
  });
});
