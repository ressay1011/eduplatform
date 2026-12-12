/**
 * Validación de variables de entorno al boot (Zod — AGENTS.md §2.2).
 * Carga `.env` en desarrollo (dotenv; en prod las vars vienen del entorno).
 * Si falta o es inválida una variable requerida, la API NO arranca (fail fast).
 */
import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    /** Orígenes del frontend separados por coma. */
    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    /**
     * Proxies de confianza delante de la API. 0 en local/test (una cabecera
     * X-Forwarded-For del cliente NO debe mover req.ip); 1 en Render, donde el
     * edge añade la IP real. Si se expone la API sin edge, dejar 0.
     */
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
    /** Rol de runtime SIEMPRE app_user (sujeto a RLS). Obligatoria en producción. */
    DATABASE_URL: z.url().optional(),
    /** Pepper de tokens de sesión (sha256(token + pepper)). */
    TOKEN_PEPPER: z.string().min(16, 'TOKEN_PEPPER debe tener al menos 16 caracteres'),
    /** Rate limiting global: requests por ventana de 60s, por IP. */
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
    /**
     * Rate limiting estricto de /auth/login y /auth/contexto-colegio (por IP y
     * ventana de 60 s). No puede ser bajo: decenas de usuarios de un colegio
     * comparten IP por NAT y la mañana concentra los accesos. El ataque de
     * diccionario contra UNA cuenta lo corta el bloqueo por usuario (5 fallos
     * → 423), que no depende de la IP.
     */
    THROTTLE_LOGIN_LIMIT: z.coerce.number().int().positive().default(120),
    /**
     * Rate limiting de la solicitud pública de recuperación (por IP y ventana
     * de 60 s). Es bajo a propósito: el aviso de recuperación envía correo e
     * invalida enlaces anteriores. El cooldown por identificador en la cola
     * evita que una misma cuenta reciba más de un correo cada 10 minutos.
     */
    THROTTLE_RECUPERACION_LIMIT: z.coerce.number().int().positive().default(10),
    /**
     * Cambio de contraseña: además del login, la contraseña actual es una
     * credencial que no debe poder probarse a 120/min desde una sesión robada.
     */
    THROTTLE_CAMBIAR_PASSWORD_LIMIT: z.coerce.number().int().positive().default(5),
    /**
     * SameSite de la cookie de sesión. `lax` funciona cuando web y API comparten
     * dominio registrable (app./api.eduplatform.co). Con Vercel + Render en
     * dominios distintos hay que poner `none` (y `secure`, que ya es
     * obligatorio fuera de development) o la cookie no viaja y el login falla.
     */
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    /**
     * Escotilla explícita para `COOKIE_SAMESITE=none` (web y API en dominios
     * registrables distintos). Con `none` la cookie viaja también en POST de
     * otros sitios; la API exige token CSRF ligado a la sesión y un `Origin`
     * permitido, pero se mantiene la escotilla para que `none` sea una decisión
     * consciente y no una herencia por descuido.
     */
    COOKIE_SAMESITE_NONE_OK: z
      .enum(['true', 'false'])
      .default('false')
      .transform((valor) => valor === 'true'),
    /**
     * App token de datos.gov.co (Socrata) para la consulta por código DANE.
     * Opcional: sin él la petición sale del pool por IP (sin cupo propio); con
     * él, 1.000 peticiones/hora. No es una credencial de datos —los datasets
     * son abiertos— pero se mantiene en el entorno y no en el código.
     */
    /** Resend: clave de envío y remitente verificado. Opcionales en local. */
    RESEND_API_KEY: z.preprocess(
      (valor) => (typeof valor === 'string' && valor.trim() === '' ? undefined : valor),
      z.string().trim().min(10).optional(),
    ),
    RESEND_FROM: z.preprocess(
      (valor) => (typeof valor === 'string' && valor.trim() === '' ? undefined : valor),
      z.string().trim().min(3).max(320).optional(),
    ),
    /** URL pública de la web para armar los enlaces mágicos. */
    WEB_URL: z.url().default('http://localhost:3000'),
    DATOS_GOV_APP_TOKEN: z.preprocess(
      // Una variable vacía en el `.env` (plantilla copiada sin rellenar) no debe
      // tumbar el arranque: se trata como ausente.
      (valor) => (typeof valor === 'string' && valor.trim() === '' ? undefined : valor),
      z.string().trim().min(10).optional(),
    ),
  })
  .superRefine((val, ctx) => {
    if (val.COOKIE_SAMESITE === 'none' && !val.COOKIE_SAMESITE_NONE_OK) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SAMESITE'],
        message:
          'COOKIE_SAMESITE=none deja la cookie disponible en POST de otros sitios; la API exige token CSRF y Origin permitido, pero la decisión debe ser explícita. Si de verdad la web y la API están en dominios distintos, define COOKIE_SAMESITE_NONE_OK=true.',
      });
    }
    if (val.NODE_ENV === 'production' && val.DATABASE_URL === undefined) {
      ctx.addIssue({
        // Zod 4 deprecó `z.ZodIssueCode.*`: ahora se usa el literal.
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL es obligatoria en producción',
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/** Variables de entorno validadas. Importar SIEMPRE desde aquí, no `process.env`. */
export const env: Env = EnvSchema.parse(process.env);
