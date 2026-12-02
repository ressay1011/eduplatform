/**
 * Tests de los esquemas Zod de autenticación.
 * AAA + casos límite: formato de correo, longitud de contraseña y
 * reglas del subdominio (DNS-safe).
 */

import { describe, it, expect } from 'vitest';
import {
  LoginRequestSchema,
  CambioPasswordSchema,
  CodigoColegioSchema,
  UsuarioSchema,
  sufijoDeUsuario,
} from '../index';

describe('LoginRequestSchema', () => {
  it('acepta un login válido y aplica rememberMe=false por defecto', () => {
    const r = LoginRequestSchema.safeParse({
      usuario: 'admin@juanaarias',
      password: 'segura123',
      subdominio: 'juanaarias',
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.rememberMe).toBe(false);
  });

  it('descarta el campo legado codigo: el tenant sale solo del sufijo (R5)', () => {
    const r = LoginRequestSchema.safeParse({
      usuario: 'admin@juanaarias',
      password: 'segura123',
      codigo: 'juanaarias',
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).not.toHaveProperty('codigo');
  });

  it('rechaza un nombre de usuario inválido', () => {
    const r = LoginRequestSchema.safeParse({ usuario: 'ab', password: 'segura123' });
    expect(r.success).toBe(false);
  });

  it('conserva la caja del usuario y recorta espacios', () => {
    const r = LoginRequestSchema.safeParse({ usuario: '  Admin@Juana  ', password: 'segura123' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.usuario).toBe('Admin@Juana');
  });

  it('el sufijo del usuario (el código del colegio) se lee en minúsculas', () => {
    expect(sufijoDeUsuario('Admin@JuanaArias')).toBe('juanaarias');
    expect(sufijoDeUsuario('admin@juanaArias')).toBe('juanaarias');
  });

  it('acepta una contraseña corta: el mínimo de 8 es de creación, no de login', () => {
    // Una cuenta importada con clave corta tiene que poder entrar; si no, queda
    // fuera para siempre (la API respondía 400 antes de comparar la clave).
    const r = LoginRequestSchema.safeParse({ usuario: 'admin@juana', password: 'corta' });
    expect(r.success).toBe(true);
  });

  it('rechaza la contraseña vacía', () => {
    const r = LoginRequestSchema.safeParse({ usuario: 'admin@juana', password: '' });
    expect(r.success).toBe(false);
  });
});

describe('CambioPasswordSchema', () => {
  it('acepta una contraseña con mayúscula, minúscula y número', () => {
    const r = CambioPasswordSchema.safeParse({
      passwordActual: 'Actual123',
      passwordNueva: 'Segura123',
    });
    expect(r.success).toBe(true);
  });

  it('acepta el cambio sin contraseña actual: el primer login ya usó la temporal', () => {
    expect(CambioPasswordSchema.safeParse({ passwordNueva: 'Segura123' }).success).toBe(true);
  });

  it.each([
    ['todominusculas1', 'sin mayúscula'],
    ['TODOMAYUSCULAS1', 'sin minúscula'],
    ['SinNumeros', 'sin número'],
    ['Ab1', 'demasiado corta'],
  ])('rechaza "%s" (%s)', (passwordNueva) => {
    expect(
      CambioPasswordSchema.safeParse({ passwordActual: 'Actual123', passwordNueva }).success,
    ).toBe(false);
  });
});

describe('ñ en el identificador y en el código', () => {
  it('acepta la ñ en el usuario y en el código del colegio', () => {
    expect(UsuarioSchema.safeParse('muñoz@juanaarias').success).toBe(true);
    expect(UsuarioSchema.safeParse('peña').success).toBe(true);
    expect(CodigoColegioSchema.safeParse('peña').success).toBe(true);
    expect(CodigoColegioSchema.safeParse('PEÑA').success).toBe(true);
  });

  it('sigue rechazando lo que no son letras, números, puntos o guiones', () => {
    expect(UsuarioSchema.safeParse('muñoz!@juanaarias').success).toBe(false);
    expect(CodigoColegioSchema.safeParse('-peña-').success).toBe(false);
    expect(CodigoColegioSchema.safeParse('colegio.edu').success).toBe(false);
  });

  it('el sufijo con ñ vuelve en minúsculas y el login lo acepta', () => {
    expect(sufijoDeUsuario('mmuñoz@PEÑA')).toBe('peña');
    expect(
      LoginRequestSchema.safeParse({ usuario: 'mmuñoz@PEÑA', password: 'Clave1234!' }).success,
    ).toBe(true);
  });
});

describe('límites del identificador', () => {
  it('acepta 24 caracteres locales y rechaza 25', () => {
    expect(UsuarioSchema.safeParse('a'.repeat(24)).success).toBe(true);
    expect(UsuarioSchema.safeParse('a'.repeat(25)).success).toBe(false);
    expect(UsuarioSchema.safeParse(`${'a'.repeat(24)}@juanaarias`).success).toBe(true);
    expect(UsuarioSchema.safeParse(`${'a'.repeat(25)}@juanaarias`).success).toBe(false);
  });

  it('el usuario compuesto con el código máximo sigue dentro del total', () => {
    expect(UsuarioSchema.safeParse(`${'a'.repeat(24)}@${'b'.repeat(32)}`).success).toBe(true);
  });
});

describe('límite de contraseña', () => {
  it('acepta 32 caracteres y rechaza 33 en creación y login', () => {
    const de32 = `Aa1${'x'.repeat(29)}`;
    const de33 = `Aa1${'x'.repeat(30)}`;

    expect(CambioPasswordSchema.safeParse({ passwordNueva: de32 }).success).toBe(true);
    expect(CambioPasswordSchema.safeParse({ passwordNueva: de33 }).success).toBe(false);
    expect(
      LoginRequestSchema.safeParse({ usuario: 'admin@juanaarias', password: de32 }).success,
    ).toBe(true);
    expect(
      LoginRequestSchema.safeParse({ usuario: 'admin@juanaarias', password: de33 }).success,
    ).toBe(false);
  });
});

describe('sufijoDeUsuario', () => {
  it('devuelve el colegio de un usuario sin TLD', () => {
    expect(sufijoDeUsuario('admin@juanaarias')).toBe('juanaarias');
    expect(sufijoDeUsuario('  Rector.Garcia@Colegio-Norte  ')).toBe('colegio-norte');
  });

  it('ignora correos reales (el sufijo lleva puntos)', () => {
    expect(sufijoDeUsuario('admin@colegio.edu.co')).toBeNull();
    expect(sufijoDeUsuario('alguien@gmail.com')).toBeNull();
  });

  it('devuelve null sin @ o con sufijo inválido', () => {
    expect(sufijoDeUsuario('rector.garcia')).toBeNull();
    expect(sufijoDeUsuario('@colegio')).toBeNull();
    expect(sufijoDeUsuario('admin@')).toBeNull();
    expect(sufijoDeUsuario('admin@-mal-')).toBeNull();
  });
});
