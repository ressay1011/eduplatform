/**
 * Código público de verificación de certificados
 * (`certificados.codigo_verificacion`).
 *
 * Lo genera el API con `randomBytes(9).toString('base64url')`: 12 caracteres
 * (72 bits). La regla vive aquí para que el esquema Zod del API y la web usen
 * la MISMA: un código truncado o pegado con espacios se rechaza sin llegar a
 * la consulta cross-tenant.
 *
 * Sin zod a propósito: la web lo importa y no debe arrastrar el paquete
 * entero al navegador.
 */
export const CODIGO_VERIFICACION_LARGO = 12;

export const CODIGO_VERIFICACION_RE = /^[A-Za-z0-9_-]{12}$/;

/** `true` solo si el texto ya viene normalizado (sin espacios) y es un código. */
export function esCodigoVerificacionValido(valor: string): boolean {
  return CODIGO_VERIFICACION_RE.test(valor);
}
