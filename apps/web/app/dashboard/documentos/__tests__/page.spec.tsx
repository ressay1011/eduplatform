/**
 * Historial de documentos: el botón de anular depende del permiso y la
 * confirmación exige un motivo antes de llamar al API.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CertificadoEmitido, MeResponse } from '@eduplatform/types';

const { mockPush, mockReplace } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockReplace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

vi.mock('@/lib/api', () => ({
  getSesion: vi.fn(),
  getOnboarding: vi.fn(),
  cerrarSesion: vi.fn(),
  listarEstudiantes: vi.fn(),
}));

vi.mock('@/lib/academico', () => ({
  getPlantillas: vi.fn(),
  listarCertificados: vi.fn(),
  emitirCertificado: vi.fn(),
  crearPlantilla: vi.fn(),
  anularCertificado: vi.fn(),
}));

import { anularCertificado, getPlantillas, listarCertificados } from '@/lib/academico';
import { getOnboarding, getSesion, listarEstudiantes } from '@/lib/api';
import DocumentosPage from '../page';

const SESION: MeResponse = {
  tipo: 'colegio',
  csrfToken: 'csrf-test',
  usuario: {
    id: 'u1',
    usuario: 'admin@juanaarias',
    emailContacto: null,
    nombres: 'Yasser Daniel',
    apellidos: 'Ariza Barrios',
    esAdmin: true,
    debeCambiarPassword: false,
  },
  colegio: {
    id: 'c1',
    nombre: 'I.E.T.D. Juana Arias',
    codigoDane: '147555000295',
    primaryColor: null,
    secondaryColor: null,
    tertiaryColor: null,
    palette: null,
  },
  permisos: [],
  esAdmin: true,
};

const VIGENTE: CertificadoEmitido = {
  id: 'cert-1',
  tipo: 'ESTUDIO',
  estado: 'VIGENTE',
  nombrePlantilla: 'Certificado de estudio',
  estudianteId: 'e1',
  estudianteNombre: 'Ana María Pérez',
  codigoVerificacion: 'AXKL9z9OGVMy',
  consecutivo: '2026-000001',
  fechaGeneracion: '2026-11-23T13:41:24.000Z',
  pdfUrl: null,
};

const ANULADO: CertificadoEmitido = {
  ...VIGENTE,
  id: 'cert-2',
  estado: 'ANULADO',
  consecutivo: '2026-000002',
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DocumentosPage />
    </QueryClientProvider>,
  );
}

describe('Documentos · anulación', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSesion).mockResolvedValue(SESION);
    vi.mocked(getOnboarding).mockResolvedValue({} as never);
    vi.mocked(getPlantillas).mockResolvedValue([]);
    vi.mocked(listarEstudiantes).mockResolvedValue({ items: [], total: 0, page: 1, limit: 100 });
    vi.mocked(listarCertificados).mockResolvedValue([VIGENTE, ANULADO]);
    vi.mocked(anularCertificado).mockResolvedValue({ id: 'cert-1', estado: 'ANULADO' });
  });

  it('anula con motivo y refresca el historial', async () => {
    renderPage();

    expect(await screen.findByText('2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Vigente')).toBeInTheDocument();
    expect(screen.getByText('Anulado')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /anular certificado 2026-000001/i }));
    expect(
      screen.getByRole('heading', { name: /anular certificado 2026-000001/i }),
    ).toBeInTheDocument();

    const confirmar = screen.getByRole('button', { name: /^anular certificado$/i });
    expect(confirmar).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Motivo'), 'error de emisión');
    expect(confirmar).toBeEnabled();
    await userEvent.click(confirmar);

    await waitFor(() => {
      expect(anularCertificado).toHaveBeenCalledWith('cert-1', 'error de emisión');
    });
    expect(await screen.findByText('Certificado 2026-000001 anulado')).toBeInTheDocument();
  });

  it('no ofrece anular sin el permiso documentos.anular', async () => {
    vi.mocked(getSesion).mockResolvedValue({
      ...SESION,
      esAdmin: false,
      permisos: ['documentos.generar', 'documentos.ver_historial'],
    });
    renderPage();

    expect(await screen.findByText('2026-000001')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /anular certificado 2026-000001/i }),
    ).not.toBeInTheDocument();
  });
});
