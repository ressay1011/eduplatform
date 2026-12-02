/**
 * @Plataforma() — marca una ruta como exclusiva del nivel plataforma.
 *
 * El PermissionsGuard la usa para dos cosas: una sesión de colegio no entra
 * (403) y una sesión de plataforma no necesita `@RequirePermission`. Sin este
 * decorador, una sesión de plataforma solo puede pasar por rutas marcadas con
 * `@CualquierSesion()` (auth/me, logout...).
 */
import { SetMetadata } from '@nestjs/common';

export const IS_PLATFORM_ROUTE = 'isPlatformRoute';

export const Plataforma = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_PLATFORM_ROUTE, true);
