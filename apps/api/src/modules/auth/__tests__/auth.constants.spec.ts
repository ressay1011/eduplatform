import { describe, expect, it } from 'vitest';
import { nombreCookieSesion } from '../auth.constants';

describe('cookie de sesión', () => {
  it('usa __Host- solo cuando la cookie va con Secure', () => {
    expect(nombreCookieSesion(false)).toBe('eduplatform_sesion');
    expect(nombreCookieSesion(true)).toBe('__Host-eduplatform_sesion');
  });
});
