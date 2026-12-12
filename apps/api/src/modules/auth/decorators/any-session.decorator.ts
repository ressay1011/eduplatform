/**
 * @CualquierSesion() — rutas que aceptan tanto una sesión de colegio como una
 * de plataforma (hoy: `auth/me`, `auth/logout` y `auth/cambiar-password`).
 *
 * Sin este decorador, el PermissionsGuard rechaza una sesión de plataforma en
 * cualquier ruta que no sea `@Plataforma()`: el nivel plataforma no entra a
 * endpoints de colegio ni por accidente.
 */
import { SetMetadata } from '@nestjs/common';

export const ANY_SESSION_KEY = 'anySession';

export const CualquierSesion = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ANY_SESSION_KEY, true);
