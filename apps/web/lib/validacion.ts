/**
 * Validaciones de entrada del login.
 *
 * El correo se valida sin expresión regular: la que había
 * (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`) tiene retroceso superlineal según Sonar
 * (S8786) y además rechaza/acepta casos raros de forma difícil de razonar.
 * Aquí se comprueba la estructura por partes, en tiempo lineal.
 */
export function esEmailValido(valor: string): boolean {
  if (valor.length === 0 || valor.length > 254) return false;
  if (/\s/.test(valor)) return false;

  const partes = valor.split('@');
  if (partes.length !== 2) return false;

  const local = partes[0] ?? '';
  const dominio = partes[1] ?? '';
  if (local.length === 0 || local.length > 64) return false;

  const etiquetas = dominio.split('.');
  if (etiquetas.length < 2) return false;

  return etiquetas.every(
    (etiqueta) =>
      etiqueta.length > 0 &&
      etiqueta.length <= 63 &&
      !etiqueta.startsWith('-') &&
      !etiqueta.endsWith('-'),
  );
}

/**
 * NIT y su validación viven en `@eduplatform/types`: la misma regla tiene que
 * correr en el wizard y en el `ColegioOnboardingSchema` de la API.
 */
export { digitoVerificadorNit, esNitValido, normalizarNit } from '@eduplatform/types';
import { UsuarioSchema } from '@eduplatform/types';

/**
 * Nombre de usuario del colegio (no es un correo): parte local 3–24, total
 * 3–64, letras en cualquier caja, números, punto, guion, guion bajo y `@`, sin
 * espacios. Usa el MISMO `UsuarioSchema` que valida la API para no duplicar la
 * regla; antes había una copia manual que podía desincronizarse.
 */
export function esUsuarioValido(valor: string): boolean {
  return UsuarioSchema.safeParse(valor).success;
}

/** Teléfono: de 7 a 12 dígitos (con +57 deja 12), con espacios, paréntesis y guiones. */
export function esTelefonoValido(valor: string): boolean {
  if (!/^[\d\s()+-]+$/.test(valor)) return false;
  const digitos = valor.replace(/\D/g, '');
  return digitos.length >= 7 && digitos.length <= 12;
}
