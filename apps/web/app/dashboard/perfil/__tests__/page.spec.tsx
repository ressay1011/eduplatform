/**
 * /dashboard/perfil — la cuenta del admin es estable: el formulario cambia
 * solo la parte local y exige la contraseña actual. La API y la sesión van
 * mockeadas; el contrato real se cubre en los e2e de la API.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse, UsuarioListado } from '@eduplatform/types';

const { mockActualizar, mockCambiarPassword } = vi.hoisted(() => ({
  mockActualizar: vi.fn(),
  mockCambiarPassword: vi.fn(),
}));

vi.mock('@/components/DashboardShell', () => ({
  DashboardShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/hooks/useSesion', () => ({
  SESION_KEY: ['sesion'],
  useSesion: () => ({ data: SESION }),
}));

vi.mock('@/hooks/useUsuarios', () => ({
  useUsuario: () => ({ data: USUARIO, isLoading: false, isError: false, error: null }),
  useActualizarUsuario: () => ({ mutateAsync: mockActualizar, isPending: false }),
}));

vi.mock('@/lib/api', () => {
  class ApiErrorMock extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return { ApiError: ApiErrorMock, cambiarPassword: mockCambiarPassword };
});

import PerfilPage from '../page';

const SESION: MeResponse = {
  tipo: 'colegio',
  csrfToken: 'csrf-test',
  usuario: {
    id: 'u1',
    usuario: 'admin@juanaarias',
    emailContacto: 'rector@juanaarias.edu.co',
    nombres: 'Yasser',
    apellidos: 'Ariza',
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

const USUARIO: UsuarioListado = {
  id: 'u1',
  nombres: 'Yasser',
  apellidos: 'Ariza',
  usuario: 'admin@juanaarias',
  emailContacto: 'rector@juanaarias.edu.co',
  tipoDocumento: 'CC',
  numeroDocumento: '123',
  esAdmin: true,
  activo: true,
  debeCambiarPassword: false,
  ultimoAcceso: null,
  permisos: [],
};

function renderizar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <PerfilPage />
    </QueryClientProvider>,
  );
}

describe('Mi perfil del admin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActualizar.mockResolvedValue({ ...USUARIO, usuario: 'rector@juanaarias' });
    mockCambiarPassword.mockResolvedValue(undefined);
  });

  it('muestra el código del colegio fijo y pide la actual al cambiar la parte local', async () => {
    const user = userEvent.setup();
    renderizar();

    const local = await screen.findByLabelText('Nombre de usuario');
    expect((local as HTMLInputElement).value).toBe('admin');
    expect(screen.getAllByText('@juanaarias').length).toBeGreaterThan(0);

    await user.clear(local);
    await user.type(local, 'rector');

    const actual = await screen.findByLabelText('Contraseña actual para confirmar el cambio');
    await user.type(actual, 'Actual123!');
    await user.click(screen.getByRole('button', { name: /Guardar datos/ }));

    await waitFor(() => {
      expect(mockActualizar).toHaveBeenCalledWith({
        usuario: 'rector',
        passwordActual: 'Actual123!',
      });
    });
  });

  it('cambia la contraseña normal con la actual y la confirmación', async () => {
    const user = userEvent.setup();
    renderizar();

    await user.type(screen.getByLabelText('Contraseña actual'), 'Actual123!');
    await user.type(screen.getByLabelText('Nueva contraseña'), 'Nueva123!');
    await user.type(screen.getByLabelText('Confirmar nueva contraseña'), 'Nueva123!');
    await user.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));

    await waitFor(() => {
      expect(mockCambiarPassword).toHaveBeenCalledWith({
        passwordActual: 'Actual123!',
        passwordNueva: 'Nueva123!',
      });
    });
  });
});
