/**
 * Contraseña temporal del admin de un colegio.
 *
 * 12 caracteres con mayúscula, minúscula, dígito y símbolo; generada con el
 * RNG criptográfico (nunca `Math.random`, que Sonar marca como seguridad) y
 * mezclada con Fisher–Yates. Se muestra UNA vez en la respuesta del alta o del
 * reset y no se escribe en logs.
 */
import { randomInt } from 'node:crypto';

const MAYUS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MINUS = 'abcdefghijkmnopqrstuvwxyz';
const DIGITOS = '23456789';
const SIMBOLOS = '!@#$%&*';
const TODOS = MAYUS + MINUS + DIGITOS + SIMBOLOS;

export function generarPasswordTemporal(): string {
  const uno = (juego: string): string => juego[randomInt(juego.length)] ?? 'a';
  const base = [uno(MAYUS), uno(MINUS), uno(DIGITOS), uno(SIMBOLOS)];
  while (base.length < 12) base.push(uno(TODOS));
  for (let i = base.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [base[i], base[j]] = [base[j] as string, base[i] as string];
  }
  return base.join('');
}
