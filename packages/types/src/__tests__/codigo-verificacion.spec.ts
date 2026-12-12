/** Regla única del código público de verificación (API y web). */
import { describe, expect, it } from 'vitest';
import {
  CODIGO_VERIFICACION_LARGO,
  CODIGO_VERIFICACION_RE,
  esCodigoVerificacionValido,
} from '../codigo-verificacion';
import { CodigoVerificacionSchema } from '../documentos';

// El que emite el API con randomBytes(9) y el que usa el fixture de la web.
const VALIDO = 'AXKL9z9OGVMy';

describe('código de verificación', () => {
  it('acepta el código que genera el API (12 caracteres base64url)', () => {
    expect(CODIGO_VERIFICACION_LARGO).toBe(VALIDO.length);
    expect(esCodigoVerificacionValido(VALIDO)).toBe(true);
    expect(CODIGO_VERIFICACION_RE.test(VALIDO)).toBe(true);
  });

  it('rechaza un código truncado o con un carácter de más', () => {
    expect(esCodigoVerificacionValido(VALIDO.slice(0, -1))).toBe(false);
    expect(esCodigoVerificacionValido(`${VALIDO}x`)).toBe(false);
  });

  it('rechaza espacios, acentos y el alfabeto base64 clásico', () => {
    expect(esCodigoVerificacionValido(` ${VALIDO}`)).toBe(false);
    expect(esCodigoVerificacionValido(`${VALIDO.slice(0, -1)}ñ`)).toBe(false);
    expect(esCodigoVerificacionValido(`${VALIDO.slice(0, -1)}+`)).toBe(false);
    expect(esCodigoVerificacionValido(`${VALIDO.slice(0, -1)}/`)).toBe(false);
  });

  it('rechaza el vacío', () => {
    expect(esCodigoVerificacionValido('')).toBe(false);
  });

  it('el esquema del API recorta espacios y rechaza el resto', () => {
    expect(CodigoVerificacionSchema.parse(`  ${VALIDO}  `)).toBe(VALIDO);
    expect(() => CodigoVerificacionSchema.parse(VALIDO.slice(0, -1))).toThrow();
  });
});
