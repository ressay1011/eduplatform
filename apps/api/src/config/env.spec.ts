/**
 * Validación de entorno al arranque: lo que la API no debe aceptar en silencio.
 *
 * Cada caso reimporta el módulo (`vi.resetModules`) porque `env.ts` valida al
 * cargarse: la prueba es el propio arranque.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const BASE: Record<string, string> = {
  TOKEN_PEPPER: 'pepper-de-prueba-1234567890',
  DATABASE_URL: 'postgresql://app_user:clave@127.0.0.1:5432/eduplatform',
};

const CLAVES = ['NODE_ENV', 'COOKIE_SAMESITE', 'COOKIE_SAMESITE_NONE_OK'];

async function cargar(extra: Record<string, string>): Promise<unknown> {
  vi.resetModules();
  vi.doMock('dotenv/config', () => ({}));
  Object.assign(process.env, BASE, extra);
  return import('./env');
}

describe('env', () => {
  const previo: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const clave of CLAVES) previo[clave] = process.env[clave];
  });

  afterEach(() => {
    for (const clave of CLAVES) {
      if (previo[clave] === undefined) delete process.env[clave];
      else process.env[clave] = previo[clave];
    }
    vi.doUnmock('dotenv/config');
    vi.resetModules();
  });

  it('rechaza sameSite=none sin la escotilla explícita', async () => {
    await expect(cargar({ COOKIE_SAMESITE: 'none' })).rejects.toThrow(
      /COOKIE_SAMESITE_NONE_OK=true/,
    );
  });

  it('acepta sameSite=none cuando se pide a propósito', async () => {
    const modulo = (await cargar({
      COOKIE_SAMESITE: 'none',
      COOKIE_SAMESITE_NONE_OK: 'true',
    })) as { env: { COOKIE_SAMESITE: string; COOKIE_SAMESITE_NONE_OK: boolean } };
    expect(modulo.env.COOKIE_SAMESITE).toBe('none');
    expect(modulo.env.COOKIE_SAMESITE_NONE_OK).toBe(true);
  });

  it('el valor por defecto sigue siendo lax', async () => {
    const modulo = (await cargar({})) as { env: { COOKIE_SAMESITE: string } };
    expect(modulo.env.COOKIE_SAMESITE).toBe('lax');
  });
});
