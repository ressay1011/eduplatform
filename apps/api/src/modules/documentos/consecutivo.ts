/**
 * Folio del certificado: `AAAA-000001` (año de emisión + secuencia de 6 dígitos).
 * El colegio no lo escribe; el máximo del año se lee dentro de la transacción y
 * el índice único dirime las emisiones simultáneas.
 */
import { anioLocal } from '@eduplatform/types';

const LARGO_SECUENCIA = 6;

export function siguienteConsecutivo(
  ultimo: string | null | undefined,
  anio: number = anioLocal(),
): string {
  const numero =
    ultimo === null || ultimo === undefined
      ? 0
      : Number.parseInt(ultimo.slice(-LARGO_SECUENCIA), 10);
  const siguiente = Number.isFinite(numero) ? numero + 1 : 1;
  return `${anio}-${String(siguiente).padStart(LARGO_SECUENCIA, '0')}`;
}
