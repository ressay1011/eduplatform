import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';

const { mockVerificar } = vi.hoisted(() => ({
  mockVerificar: vi.fn(),
}));

vi.mock('@/lib/academico', () => ({
  verificarCertificado: mockVerificar,
}));

import { VerificarCertificadoModal } from '@/components/login/VerificarCertificadoModal';

const certificado = {
  valido: true,
  estado: 'VIGENTE' as const,
  codigo: 'AXKL9z9OGVMy',
  tipo: 'CONSTANCIA' as const,
  nombre: 'Constancia de estudio',
  colegio: 'INSTITUCIÓN EDUCATIVA TÉCNICA DEPARTAMENTAL JUANA ARIAS DE BENAVIDES',
  colegioCorto: 'I.E.T.D. Juana Arias de Benavides',
  estudiante: 'Ana María Pérez',
  documento: 'TI ***4050',
  fechaGeneracion: '2026-11-23T13:41:24.000Z',
  consecutivo: '2026-000001',
  fechaAnulacion: null,
};

const anulado = {
  valido: false as const,
  estado: 'ANULADO' as const,
  codigo: certificado.codigo,
  tipo: certificado.tipo,
  nombre: certificado.nombre,
  colegio: certificado.colegio,
  colegioCorto: certificado.colegioCorto,
  fechaGeneracion: certificado.fechaGeneracion,
  consecutivo: certificado.consecutivo,
  fechaAnulacion: '2026-11-30T15:00:00.000Z',
};

describe('VerificarCertificadoModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('verifica el código y muestra el certificado', async () => {
    mockVerificar.mockResolvedValue(certificado);
    render(<VerificarCertificadoModal onCerrar={vi.fn()} />);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText(/código de verificación/i)).toHaveFocus();
    expect(screen.getByText('Impreso o compartido con el certificado.')).toBeInTheDocument();
    expect(screen.queryByText(/comprobar que el certificado/i)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/código de verificación/i), 'AXKL9z9OGVMy');
    await userEvent.click(screen.getByRole('button', { name: /^verificar$/i }));

    expect(await screen.findByText('Certificado válido')).toBeInTheDocument();
    expect(screen.queryByText(/comprobar que el certificado/i)).not.toBeInTheDocument();
    expect(screen.getByText('I.E.T.D. Juana Arias de Benavides')).toBeInTheDocument();
    expect(screen.queryByText(/INSTITUCIÓN EDUCATIVA/i)).not.toBeInTheDocument();
    expect(screen.getByText('2026-000001')).toBeInTheDocument();
    expect(screen.queryByText('Código')).not.toBeInTheDocument();
    expect(mockVerificar).toHaveBeenCalledWith('AXKL9z9OGVMy');
  });

  it('un certificado anulado se muestra como anulado', async () => {
    mockVerificar.mockResolvedValue(anulado);
    render(<VerificarCertificadoModal onCerrar={vi.fn()} />);

    await userEvent.type(screen.getByLabelText(/código de verificación/i), 'AXKL9z9OGVMy');
    await userEvent.click(screen.getByRole('button', { name: /^verificar$/i }));

    expect(await screen.findByText('Certificado anulado')).toBeInTheDocument();
    expect(screen.queryByText('Certificado válido')).not.toBeInTheDocument();
    expect(screen.getByText(/ya no es válido/i)).toBeInTheDocument();
    expect(screen.queryByText('Ana María Pérez')).not.toBeInTheDocument();
    expect(screen.queryByText('TI ***4050')).not.toBeInTheDocument();
  });

  it('muestra el error cuando el código no existe', async () => {
    mockVerificar.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Certificado no encontrado'));
    render(<VerificarCertificadoModal onCerrar={vi.fn()} />);

    // 12 caracteres: pasa la regla de formato y el 404 lo decide la API.
    await userEvent.type(screen.getByLabelText(/código de verificación/i), 'ZZZZZZZZZZZZ');
    await userEvent.click(screen.getByRole('button', { name: /^verificar$/i }));

    expect(await screen.findByText('Código no encontrado.')).toBeInTheDocument();
  });

  it('un 429 se muestra como toast, no como error del código', async () => {
    mockVerificar.mockRejectedValue(
      new ApiError(
        429,
        'RATE_LIMITED',
        'Demasiados intentos. Espera un minuto e intenta de nuevo.',
      ),
    );
    render(<VerificarCertificadoModal onCerrar={vi.fn()} />);

    await userEvent.type(screen.getByLabelText(/código de verificación/i), 'AXKL9z9OGVMy');
    await userEvent.click(screen.getByRole('button', { name: /^verificar$/i }));

    const aviso = (
      await screen.findByText('Demasiados intentos. Espera un minuto e intenta de nuevo.')
    ).closest('.m3-toast');
    expect(aviso).toHaveClass('m3-toast--error');
    // El campo no queda en estado de error: el código no es el problema.
    expect(screen.getByLabelText(/código de verificación/i)).not.toHaveAttribute('aria-invalid');
  });

  it('pide el código sin repetir instrucciones cuando el campo está vacío', async () => {
    render(<VerificarCertificadoModal onCerrar={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: /^verificar$/i }));

    expect(await screen.findByText('Escribe el código.')).toBeInTheDocument();
    expect(mockVerificar).not.toHaveBeenCalled();
  });

  it('no consulta el API si el código está truncado', async () => {
    render(<VerificarCertificadoModal onCerrar={vi.fn()} />);

    await userEvent.type(screen.getByLabelText(/código de verificación/i), 'AXKL9z9OGVM');
    await userEvent.click(screen.getByRole('button', { name: /^verificar$/i }));

    expect(await screen.findByText(/debe tener 12 caracteres/i)).toBeInTheDocument();
    expect(mockVerificar).not.toHaveBeenCalled();
  });

  it('permite volver a verificar otro certificado', async () => {
    mockVerificar.mockResolvedValue(certificado);
    render(<VerificarCertificadoModal onCerrar={vi.fn()} />);

    await userEvent.type(screen.getByLabelText(/código de verificación/i), 'AXKL9z9OGVMy');
    await userEvent.click(screen.getByRole('button', { name: /^verificar$/i }));
    await screen.findByText('Certificado válido');

    await userEvent.click(screen.getByRole('button', { name: /verificar otro/i }));
    expect(screen.getByLabelText(/código de verificación/i)).toHaveValue('');
  });

  it('cierra con el botón de cerrar', async () => {
    const onCerrar = vi.fn();
    render(<VerificarCertificadoModal onCerrar={onCerrar} />);

    await userEvent.click(screen.getByRole('button', { name: /^cerrar$/i }));
    expect(onCerrar).toHaveBeenCalledOnce();
  });
});
