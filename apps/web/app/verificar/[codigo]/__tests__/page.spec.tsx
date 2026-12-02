/**
 * Página pública /verificar/[codigo]: la regla de formato se comparte con el
 * modal, así que un código truncado no debe generar la petición.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import type { CertificadoVerificacion } from '@eduplatform/types';

const { mockVerificar, mockParams } = vi.hoisted(() => ({
  mockVerificar: vi.fn(),
  mockParams: { codigo: 'AXKL9z9OGVM' },
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ codigo: mockParams.codigo }),
}));

vi.mock('@/lib/academico', () => ({
  verificarCertificado: mockVerificar,
}));

import VerificarPage from '../page';

const CERTIFICADO: CertificadoVerificacion = {
  valido: true,
  estado: 'VIGENTE',
  codigo: 'AXKL9z9OGVMy',
  tipo: 'ESTUDIO',
  nombre: 'Certificado de estudio',
  colegio: 'INSTITUCIÓN EDUCATIVA TÉCNICA DEPARTAMENTAL JUANA ARIAS DE BENAVIDES',
  colegioCorto: 'I.E.T.D. Juana Arias de Benavides',
  estudiante: 'Ana María Pérez',
  documento: 'CC ***4050',
  fechaGeneracion: '2026-11-23T13:41:24.000Z',
  consecutivo: '2026-000001',
  fechaAnulacion: null,
};

const ANULADO: CertificadoVerificacion = {
  valido: false,
  estado: 'ANULADO',
  codigo: CERTIFICADO.codigo,
  tipo: CERTIFICADO.tipo,
  nombre: CERTIFICADO.nombre,
  colegio: CERTIFICADO.colegio,
  colegioCorto: CERTIFICADO.colegioCorto,
  fechaGeneracion: CERTIFICADO.fechaGeneracion,
  consecutivo: CERTIFICADO.consecutivo,
  fechaAnulacion: '2026-11-30T15:00:00.000Z',
};

describe('VerificarPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockParams.codigo = 'AXKL9z9OGVM';
  });

  it('no consulta el API con un código truncado', async () => {
    render(<VerificarPage />);

    expect(await screen.findByText(/debe tener 12 caracteres/i)).toBeInTheDocument();
    expect(screen.queryByText(/no encontramos/i)).not.toBeInTheDocument();
    expect(mockVerificar).not.toHaveBeenCalled();
  });

  it('un fallo de red no se pinta como «no encontramos el certificado»', async () => {
    mockParams.codigo = 'AXKL9z9OGVMy';
    mockVerificar.mockRejectedValue(
      new ApiError(0, 'NETWORK_ERROR', 'No se pudo contactar el servidor. Verifica tu conexión.'),
    );

    render(<VerificarPage />);

    expect(await screen.findByText(/no se pudo contactar el servidor/i)).toBeInTheDocument();
    expect(screen.queryByText(/no encontramos/i)).not.toBeInTheDocument();
  });

  it('un 429 muestra el aviso de intentos y no un código inexistente', async () => {
    mockParams.codigo = 'AXKL9z9OGVMy';
    mockVerificar.mockRejectedValue(
      new ApiError(
        429,
        'RATE_LIMITED',
        'Demasiados intentos. Espera un minuto e intenta de nuevo.',
      ),
    );

    render(<VerificarPage />);

    expect(
      await screen.findByText('Demasiados intentos. Espera un minuto e intenta de nuevo.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no encontramos/i)).not.toBeInTheDocument();
  });

  it('un 404 sí se pinta como código inexistente', async () => {
    mockParams.codigo = 'AXKL9z9OGVMy';
    mockVerificar.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Certificado no encontrado'));

    render(<VerificarPage />);

    expect(await screen.findByText(/código no encontrado/i)).toBeInTheDocument();
  });

  it('consulta un código completo y muestra los datos', async () => {
    mockParams.codigo = 'AXKL9z9OGVMy';
    mockVerificar.mockResolvedValue(CERTIFICADO);

    render(<VerificarPage />);

    expect(await screen.findByText('Certificado válido')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Certificado válido');
    expect(
      screen.getByText('INSTITUCIÓN EDUCATIVA TÉCNICA DEPARTAMENTAL JUANA ARIAS DE BENAVIDES'),
    ).toBeInTheDocument();
    expect(screen.getByText('Ana María Pérez')).toBeInTheDocument();
    expect(screen.getByText('CC ***4050')).toBeInTheDocument();
    expect(screen.getByText('Certificado de estudios')).toBeInTheDocument();
    expect(mockVerificar).toHaveBeenCalledWith('AXKL9z9OGVMy');
  });

  it('un certificado anulado se muestra como anulado, no como válido', async () => {
    mockParams.codigo = 'AXKL9z9OGVMy';
    mockVerificar.mockResolvedValue(ANULADO);

    render(<VerificarPage />);

    expect(await screen.findByText('Certificado anulado')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Certificado anulado');
    expect(screen.queryByText('Certificado válido')).not.toBeInTheDocument();
    expect(screen.getByText(/ya no es válido/i)).toBeInTheDocument();
    expect(screen.getByText('2026-000001')).toBeInTheDocument();
    expect(screen.queryByText('Ana María Pérez')).not.toBeInTheDocument();
    expect(screen.queryByText('CC ***4050')).not.toBeInTheDocument();
  });
});
