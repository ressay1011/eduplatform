/**
 * Configuración común de la app (la usan main.ts Y los tests e2e):
 * prefijo global /api, helmet y CORS con credenciales.
 * La validación de entrada se hace con Zod en cada controller
 * (decisión del proyecto) — sin class-validator/ValidationPipe.
 */
import type { INestApplication } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { CSRF_HEADER } from '@eduplatform/types';
import { env } from './config/env';
import { ApiExceptionFilter } from './shared/api-exception.filter';
import { origenPermitido, origenesPermitidos } from './shared/cors';

export function configureApp(app: INestApplication): void {
  // Todas las rutas de la API viven bajo /api
  app.setGlobalPrefix('api');

  // Headers de seguridad. Se deja la CSP por defecto: esta API solo responde
  // JSON bajo /api, así que la política no limita al frontend (que es otro
  // origen) y sí protege si alguna respuesta se abre como documento.
  app.use(helmet());

  // Cookies httpOnly con la sesión (auth propia) — req.cookies en los guards
  app.use(cookieParser());

  // Límite del cuerpo. El de Express (100 kb) se quedaba corto: el esquema de
  // importación admite 500 filas de matrícula (~150 kb con datos realistas) y
  // la web las manda en una sola petición, así que a partir de ~390 filas la
  // importación moría con un 500 sin explicación. `useBodyParser` es la vía de
  // Nest (no hace falta declarar `express` como dependencia directa) y se
  // aplica antes de `init()`, que es cuando Nest monta sus parsers.
  (app as NestExpressApplication).useBodyParser('json', { limit: '1mb' });

  // Render (y otros PaaS) está detrás de un proxy: sin esto req.ip sería la IP
  // del proxy y el rate limiting castigaría a TODOS los usuarios por igual.
  interface ExpressApp {
    set(clave: string, valor: unknown): void;
  }
  const expressApp: ExpressApp = app.getHttpAdapter().getInstance();
  // No confiar en X-Forwarded-For por defecto: en local/test la cabecera la
  // controla el cliente y movería req.ip (throttle y auditoría). En Render se
  // activa con TRUST_PROXY=1 cuando el edge añade la IP real.
  expressApp.set('trust proxy', env.TRUST_PROXY);

  // CORS con credenciales — necesario para las cookies del auth en el navegador.
  // Acepta orígenes exactos o con comodín de una etiqueta (previews de Vercel).
  const permitidos = origenesPermitidos(env.CORS_ORIGINS);
  const cors: CorsOptions = {
    origin: (origen, callback) => {
      // Sin cabecera Origin (curl, mismo origen) no es una petición CORS.
      callback(null, origen === undefined || origenPermitido(origen, permitidos));
    },
    credentials: true,
    allowedHeaders: ['Content-Type', CSRF_HEADER],
  };
  app.enableCors(cors);

  // Toda respuesta autenticada es dato personal: que no la guarde ningún
  // proxy/CDN ni el caché del navegador (Ley 1581; S6 del informe).
  app.use(
    (
      _req: unknown,
      res: { setHeader(nombre: string, valor: string): void },
      siguiente: () => void,
    ) => {
      res.setHeader('Cache-Control', 'no-store');
      siguiente();
    },
  );

  // Toda respuesta de error sigue el contrato {success:false, error:{code,...}}
  app.useGlobalFilters(new ApiExceptionFilter());
}
