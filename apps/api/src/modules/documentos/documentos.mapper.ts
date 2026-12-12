/**
 * Mapper público de certificados: enmascara el documento y deriva `valido` del
 * estado. La verificación no debe devolver el número completo del estudiante.
 */
import { EstadoCertificado } from '@eduplatform/types';
import type { CertificadoVerificacion, TipoCertificado, TipoDocumento } from '@eduplatform/types';

export interface FilaVerificacion {
  codigo: string;
  tipo: TipoCertificado;
  nombre: string;
  colegio: string;
  colegioCorto: string;
  estudiante: string;
  tipoDocumento: TipoDocumento | null;
  numeroDocumento: string | null;
  estado: EstadoCertificado;
  fechaGeneracion: Date;
  consecutivo: string;
  fechaAnulacion: Date | null;
}

export function enmascararDocumento(
  tipo: TipoDocumento | null,
  numero: string | null,
): string | null {
  const limpio = numero?.trim() ?? '';
  if (limpio === '') return null;
  const visibles = limpio.slice(-4);
  return tipo === null ? `***${visibles}` : `${tipo} ***${visibles}`;
}

export function aCertificadoVerificacion(fila: FilaVerificacion): CertificadoVerificacion {
  const base = {
    codigo: fila.codigo,
    tipo: fila.tipo,
    nombre: fila.nombre,
    colegio: fila.colegio,
    colegioCorto: fila.colegioCorto.trim() === '' ? fila.colegio : fila.colegioCorto,
    fechaGeneracion: fila.fechaGeneracion.toISOString(),
    consecutivo: fila.consecutivo,
    fechaAnulacion: fila.fechaAnulacion?.toISOString() ?? null,
  };

  // La anulación retira el certificado del ámbito público: no se devuelven
  // nombre ni documento del estudiante. El detalle interno del colegio sí
  // conserva esos datos para auditoría.
  if (fila.estado === EstadoCertificado.ANULADO) {
    return {
      ...base,
      valido: false as const,
      estado: 'ANULADO' as const,
    };
  }

  return {
    ...base,
    valido: true as const,
    estado: 'VIGENTE' as const,
    estudiante: fila.estudiante,
    documento: enmascararDocumento(fila.tipoDocumento, fila.numeroDocumento),
    fechaAnulacion: null,
  };
}
