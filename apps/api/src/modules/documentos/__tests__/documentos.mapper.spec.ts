/** Contrato público: nombre completo, colegio oficial, documento enmascarado. */
import { describe, expect, it } from 'vitest';
import { EstadoCertificado, TipoCertificado, TipoDocumento } from '@eduplatform/types';
import { aCertificadoVerificacion, enmascararDocumento } from '../documentos.mapper';

describe('enmascararDocumento', () => {
  it('conserva el tipo y los últimos cuatro dígitos', () => {
    expect(enmascararDocumento(TipoDocumento.CC, '1020304050')).toBe('CC ***4050');
  });

  it('enmascara aunque no haya tipo de documento', () => {
    expect(enmascararDocumento(null, '1020304050')).toBe('***4050');
  });

  it('devuelve null cuando el estudiante no tiene documento', () => {
    expect(enmascararDocumento(null, null)).toBeNull();
    expect(enmascararDocumento(TipoDocumento.TI, '   ')).toBeNull();
  });
});

const FILA = {
  codigo: 'AXKL9z9OGVMy',
  tipo: TipoCertificado.ESTUDIO,
  nombre: 'Certificado de estudio',
  colegio: 'I.E.T.D. Juana Arias de Benavides',
  colegioCorto: 'I.E.T.D. Juana Arias de Benavides',
  estudiante: 'Ana María Pérez',
  tipoDocumento: TipoDocumento.CC,
  numeroDocumento: '1020304050',
  estado: EstadoCertificado.VIGENTE,
  fechaGeneracion: new Date('2026-11-23T13:41:24.000Z'),
  consecutivo: '2026-000001',
  fechaAnulacion: null,
};

describe('aCertificadoVerificacion', () => {
  it('marca como válido un certificado vigente', () => {
    expect(aCertificadoVerificacion(FILA)).toEqual({
      valido: true,
      estado: EstadoCertificado.VIGENTE,
      codigo: 'AXKL9z9OGVMy',
      tipo: TipoCertificado.ESTUDIO,
      nombre: 'Certificado de estudio',
      colegio: 'I.E.T.D. Juana Arias de Benavides',
      colegioCorto: 'I.E.T.D. Juana Arias de Benavides',
      estudiante: 'Ana María Pérez',
      documento: 'CC ***4050',
      fechaGeneracion: '2026-11-23T13:41:24.000Z',
      consecutivo: '2026-000001',
      fechaAnulacion: null,
    });
  });

  it('marca como no válido un certificado anulado y oculta los datos del estudiante', () => {
    const anulado = {
      ...FILA,
      estado: EstadoCertificado.ANULADO,
      fechaAnulacion: new Date('2026-11-30T15:00:00.000Z'),
    };
    const resultado = aCertificadoVerificacion(anulado);
    expect(resultado.valido).toBe(false);
    expect(resultado.estado).toBe(EstadoCertificado.ANULADO);
    expect(resultado.fechaAnulacion).toBe('2026-11-30T15:00:00.000Z');
    expect('estudiante' in resultado).toBe(false);
    expect('documento' in resultado).toBe(false);
  });

  it('cae al nombre oficial si el colegio no tiene nombre corto', () => {
    const resultado = aCertificadoVerificacion({ ...FILA, colegioCorto: '   ' });
    expect(resultado.colegioCorto).toBe(FILA.colegio);
  });
});
