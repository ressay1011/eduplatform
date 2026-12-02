/**
 * Esquemas Zod del flujo de autenticación — compartidos entre web (formularios)
 * y api (validación de entrada). AGENTS.md §1.3: validación runtime con Zod.
 */

import { z } from 'zod';
import { esParteLocalUsuarioValida, parteLocalDeUsuario, USUARIO_LARGO_MAX } from './codigo';
import type { EstadoColegio, RolPlataforma } from './entities/enums';

/** Código reservado del nivel plataforma: `usuario@eduplatform`. */
export const CODIGO_PLATAFORMA = 'eduplatform';

/** Cabecera que transporta el token CSRF ligado a la sesión. */
export const CSRF_HEADER = 'x-csrf-token';

/** ¿El código es el reservado de la plataforma? (sin caja). */
export function esCodigoPlataforma(codigo: string): boolean {
  return codigo.trim().toLowerCase() === CODIGO_PLATAFORMA;
}
import type { PaletaColegio } from './branding';

/**
 * Código del colegio: su identificador estable, el que va en el usuario
 * (`admin@juanaArias` → `juanaArias`). Lo crea el administrador de plataforma y
 * nunca se edita.
 *
 * Formato: letras en cualquier caja, números y guiones; 3–32 caracteres; no
 * empieza ni termina en guion. Se guarda tal cual se escribió y se compara sin
 * caja (`juanaArias` y `juanaarias` son el mismo colegio).
 */
export const CodigoColegioSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9Ññ](?:[A-Za-z0-9Ññ-]{1,30}[A-Za-z0-9Ññ])$/,
    'Usa letras, números y guiones (3–32 caracteres, sin empezar/terminar en guion)',
  );

/**
 * Nombre de usuario: el identificador de acceso del personal del colegio.
 *
 * NO es un correo. El colegio se resuelve por el código que va después de la
 * última `@` (`admin@juanaArias`), así que el identificador solo tiene que ser
 * único dentro del colegio; se admiten letras en cualquier caja, números, punto,
 * guion, guion bajo y `@`.
 *
 * Se guarda tal cual se escribió y se compara sin caja: `Admin@JuanaArias` y
 * `admin@juanaarias` son la misma cuenta. La parte local (antes de la última
 * `@`) va de 3 a 24 caracteres; el identificador completo, hasta 64.
 */
export const UsuarioSchema = z
  .string()
  .trim()
  .min(3, 'Mínimo 3 caracteres')
  .max(USUARIO_LARGO_MAX, 'Máximo 64 caracteres')
  .regex(
    /^[A-Za-z0-9Ññ](?:[A-Za-z0-9Ññ._@-]*[A-Za-z0-9Ññ])$/,
    'Solo letras, números, puntos, guiones y @',
  )
  .refine(
    (valor) => esParteLocalUsuarioValida(parteLocalDeUsuario(valor)),
    'La parte antes de @ debe tener entre 3 y 24 caracteres',
  );

/**
 * El sufijo y los límites del identificador viven en `codigo.ts` (sin zod) y se
 * reexportan aquí para no romper a los consumidores que ya los importaban de
 * `auth`.
 */
export {
  esParteLocalUsuarioValida,
  parteLocalDeUsuario,
  sufijoDeUsuario,
  USUARIO_LARGO_MAX,
} from './codigo';

/**
 * Login de usuario de colegio.
 *
 * El colegio sale **solo** del código que lleva el identificador
 * (`admin@juanaArias`). El campo `codigo` del body se retiró: el enlace
 * antiguo `?codigo=` ya no existe y la compatibilidad no es necesaria (R5).
 */
export const LoginRequestSchema = z.object({
  usuario: UsuarioSchema,
  /**
   * En el LOGIN solo se exige que venga. El mínimo de 8 caracteres es la
   * política de creación y cambio de contraseña (`CambioPasswordSchema`), y
   * aplicarla aquí dejaba fuera a cualquier cuenta con una clave más corta
   * —importadas o anteriores a la regla—: la API respondía 400 y el usuario no
   * podía entrar nunca. Quién decide si la clave es correcta es bcrypt; el
   * esquema solo tiene que evitar valores vacíos o absurdos.
   * Nótese que `CambioPasswordSchema.passwordActual` ya era `min(1)`: la misma
   * clave se aceptaba al cambiarla y se rechazaba al entrar.
   */
  password: z.string().min(1, 'Escribe tu contraseña').max(32),
  rememberMe: z.boolean().default(false),
});
/** Tipo de ENTRADA del login (rememberMe es opcional: el server lo defaultea). */
export type LoginRequest = z.input<typeof LoginRequestSchema>;

/**
 * El colegio se resuelve por el **código estable** que va después de la @ en el
 * usuario (`admin@juanaArias`), no por el dominio del correo. El código es
 * único e inmutable; ver `sufijoDeUsuario()`.
 */

/**
 * Cambio de contraseña (primer login o reset por admin).
 * La política exige al menos una mayúscula, una minúscula y un dígito.
 * Las reglas viven aquí para que la web y la API validen exactamente lo mismo.
 */
export interface RequisitoPassword {
  id: string;
  texto: string;
  mensaje: string;
  cumple: (password: string) => boolean;
}

export const REQUISITOS_PASSWORD: readonly RequisitoPassword[] = [
  {
    id: 'largo',
    texto: 'Mínimo 8 caracteres',
    mensaje: 'Mínimo 8 caracteres',
    cumple: (password) => password.length >= 8,
  },
  {
    id: 'mayuscula',
    texto: 'Una mayúscula',
    mensaje: 'Debe incluir al menos una mayúscula',
    cumple: (password) => /[A-Z]/.test(password),
  },
  {
    id: 'minuscula',
    texto: 'Una minúscula',
    mensaje: 'Debe incluir al menos una minúscula',
    cumple: (password) => /[a-z]/.test(password),
  },
  {
    id: 'numero',
    texto: 'Un número',
    mensaje: 'Debe incluir al menos un número',
    cumple: (password) => /[0-9]/.test(password),
  },
];

export function cumplePoliticaPassword(password: string): boolean {
  return REQUISITOS_PASSWORD.every((requisito) => requisito.cumple(password));
}

export const CambioPasswordSchema = z
  .object({
    /**
     * Obligatoria en el flujo normal; en el primer login la sesión ya se abrió
     * con la temporal y el servidor no la vuelve a pedir.
     */
    passwordActual: z.string().min(1, 'Escribe tu contraseña actual').max(32).optional(),
    passwordNueva: z
      .string()
      .max(32)
      .superRefine((password, ctx) => {
        for (const requisito of REQUISITOS_PASSWORD) {
          if (!requisito.cumple(password)) {
            ctx.addIssue({ code: 'custom', message: requisito.mensaje });
          }
        }
      }),
  })
  .strict();
export type CambioPassword = z.infer<typeof CambioPasswordSchema>;

/** Datos del usuario del colegio expuestos a la sesión. */
export interface UsuarioSesion {
  id: string;
  usuario: string;
  nombres: string;
  apellidos: string;
  /** Correo real para recuperación; null si aún no se registró. */
  emailContacto: string | null;
  esAdmin: boolean;
  debeCambiarPassword: boolean;
}

/** Datos del colegio expuestos a la sesión. */
export interface ColegioSesion {
  id: string;
  nombre: string;
  codigoDane: string;
  primaryColor: string | null;
  /** Colores propios que el colegio haya definido (pueden faltar). */
  secondaryColor: string | null;
  tertiaryColor: string | null;
  /**
   * Paleta resuelta con los tres colores (los que falten salen de
   * EduPlatform). `null` = el colegio no ha elegido ninguno: mandan los
   * tokens CSS por defecto.
   */
  palette: PaletaColegio | null;
}

/** Respuesta del login exitoso (shape que devuelve la API). */
export interface LoginResponse {
  tipo: 'colegio';
  usuario: UsuarioSesion;
  colegio: ColegioSesion;
  /** Token CSRF ligado a la sesión; se manda en `x-csrf-token` al mutar. */
  csrfToken: string;
}

/** Datos públicos del colegio para el branding del login (pre-sesión). */
export interface ContextoColegioPublico {
  /** Código estable del colegio: es lo que resuelve el login. */
  codigo: string;
  nombre: string;
  codigoDane: string;
  logoUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  tertiaryColor: string | null;
  /** Paleta resuelta; `null` cuando el colegio no ha elegido ningún color. */
  palette: PaletaColegio | null;
  municipio: string;
  departamento: string;
  estado: EstadoColegio;
}

/** Respuesta de GET /auth/me (sesión activa). Discriminada por `tipo`. */
export type MeResponse =
  | {
      tipo: 'colegio';
      usuario: UsuarioSesion;
      colegio: ColegioSesion;
      /** Códigos `modulo.accion` asignados (lista vacía si esAdmin). */
      permisos: string[];
      esAdmin: boolean;
      /** Token CSRF ligado a la sesión; se manda en `x-csrf-token` al mutar. */
      csrfToken: string;
    }
  | {
      tipo: 'plataforma';
      plataformaUsuario: {
        id: string;
        usuario: string;
        email: string;
        nombreCompleto: string;
        rol: RolPlataforma;
        debeCambiarPassword: boolean;
        fotoUrl: string | null;
      };
      /** Token CSRF ligado a la sesión; se manda en `x-csrf-token` al mutar. */
      csrfToken: string;
    };

/** Respuesta del login del nivel plataforma (mismo patrón que el de colegio). */
export interface PlataformaLoginResponse {
  tipo: 'plataforma';
  plataformaUsuario: {
    id: string;
    usuario: string;
    email: string;
    nombreCompleto: string;
    rol: RolPlataforma;
    debeCambiarPassword: boolean;
    fotoUrl: string | null;
  };
  /** Token CSRF ligado a la sesión; se manda en `x-csrf-token` al mutar. */
  csrfToken: string;
}
