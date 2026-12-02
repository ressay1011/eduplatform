/**
 * Identidad del colegio dentro del nombre de usuario: `admin@juanaArias`.
 *
 * Vive en su PROPIO módulo, sin zod, a propósito. `auth.ts` importa zod para
 * los esquemas y, en CommonJS, cualquier import de valor arrastraba el paquete
 * entero al navegador (~478 KB en el build de la web). Aquí la web solo se
 * lleva esta función; `auth.ts` la reexporta para no romper a quien ya la
 * importaba de ahí.
 */

/**
 * Colegio de un nombre de usuario: lo que va después de la última `@`
 * (`admin@juanaArias` → `juanaArias`). Es el **código** del colegio, no un
 * dominio de correo: no necesita TLD ni existir en DNS.
 *
 * Devuelve el sufijo en minúsculas (la comparación con el código es sin caja).
 */
export function sufijoDeUsuario(usuario: string): string | null {
  const limpio = usuario.trim().toLowerCase();
  const posicion = limpio.lastIndexOf('@');
  if (posicion <= 0 || posicion === limpio.length - 1) return null;
  const sufijo = limpio.slice(posicion + 1);
  return /^[a-z0-9ñ](?:[a-z0-9ñ-]{1,30}[a-z0-9ñ])$/.test(sufijo) ? sufijo : null;
}

/** Longitudes del identificador: parte local acotada y total como respaldo. */
export const PARTE_LOCAL_USUARIO_MIN = 3;
export const PARTE_LOCAL_USUARIO_MAX = 24;
export const USUARIO_LARGO_MAX = 64;

/**
 * Parte local del usuario: lo que va antes de la última `@`. Sin `@`, el
 * identificador entero es la parte local (el sufijo del colegio se añade
 * después en el alta).
 */
export function parteLocalDeUsuario(usuario: string): string {
  const posicion = usuario.lastIndexOf('@');
  return posicion === -1 ? usuario : usuario.slice(0, posicion);
}

/** `true` si la parte local tiene entre 3 y 24 caracteres. */
export function esParteLocalUsuarioValida(valor: string): boolean {
  return valor.length >= PARTE_LOCAL_USUARIO_MIN && valor.length <= PARTE_LOCAL_USUARIO_MAX;
}
