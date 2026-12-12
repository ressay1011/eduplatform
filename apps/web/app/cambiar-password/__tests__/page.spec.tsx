/**
 * Tests de la pantalla de cambio de contraseña obligatorio: lo que se agrega
 * aquí es el ojo de mostrar/ocultar en los DOS campos. La sesión y la API van
 * mockeadas; rellenar y guardar lo cubren los e2e de la API.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@eduplatform/types';

const { mockReplace, mockCambiarPassword } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  mockCambiarPassword: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: mockReplace }),
}));

vi.mock('@/lib/api', () => ({
  cambiarPassword: mockCambiarPassword,
  ApiError: class ApiErrorMock extends Error {},
}));

const SESION: MeResponse = {
  tipo: 'colegio',
  csrfToken: 'csrf-test',
  usuario: {
    id: 'u-1',
    usuario: 'rector@colegio',
    emailContacto: null,
    nombres: 'Ana',
    apellidos: 'Pérez',
    esAdmin: true,
    debeCambiarPassword: true,
  },
  colegio: {
    id: 'c-1',
    nombre: 'Colegio de Prueba',
    codigoDane: '112233445566',
    primaryColor: '#0856cf',
    secondaryColor: null,
    tertiaryColor: null,
    palette: null,
  },
  permisos: [],
  esAdmin: true,
};

vi.mock('@/hooks/useSesion', () => ({
  SESION_KEY: ['sesion'],
  useSesion: () => ({ data: SESION, isError: false }),
}));

import CambiarPasswordPage from '../page';

function renderizar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <CambiarPasswordPage />
    </QueryClientProvider>,
  );
}

describe('CambiarPasswordPage — mostrar/ocultar contraseñas', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockCambiarPassword.mockReset();
  });

  it('los dos campos empiezan ocultos y cada uno tiene su propio botón', () => {
    renderizar();

    expect(screen.getByLabelText('Nueva contraseña')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Confirmar contraseña')).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Mostrar contraseña' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Mostrar confirmación de contraseña' }),
    ).toBeInTheDocument();
  });

  it('incluye el usuario de la cuenta en un campo oculto para el gestor de contraseñas', () => {
    renderizar();

    const username = document.querySelector('input[name="username"]');
    expect(username).not.toBeNull();
    expect(username).toHaveAttribute('autocomplete', 'username');
    expect(username).toHaveAttribute('readonly');
    expect(username).toHaveAttribute('type', 'text');
    expect(username).toHaveClass('visually-hidden');
    expect(username).toHaveValue('rector@colegio');
  });

  it('muestra la contraseña nueva sin enviar el formulario y conserva lo escrito', async () => {
    renderizar();
    const campo = screen.getByLabelText('Nueva contraseña');

    await userEvent.type(campo, 'Secreta1');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));

    expect(campo).toHaveAttribute('type', 'text');
    expect(campo).toHaveValue('Secreta1');
    expect(screen.getByRole('button', { name: 'Ocultar contraseña' })).toBeInTheDocument();
    expect(mockCambiarPassword).not.toHaveBeenCalled();
  });

  it('el ojo de confirmación es independiente del de la contraseña nueva', async () => {
    renderizar();
    const nueva = screen.getByLabelText('Nueva contraseña');
    const confirmar = screen.getByLabelText('Confirmar contraseña');

    await userEvent.click(
      screen.getByRole('button', { name: 'Mostrar confirmación de contraseña' }),
    );

    expect(confirmar).toHaveAttribute('type', 'text');
    expect(nueva).toHaveAttribute('type', 'password');
  });

  it('muestra el aviso de seguridad y conserva la retroalimentación de las reglas', async () => {
    renderizar();

    expect(screen.getByRole('status')).toHaveTextContent('Seguridad de la cuenta');
    expect(screen.getByRole('status')).toHaveTextContent('Contraseña temporal');
    expect(screen.getByRole('status')).toHaveTextContent('Crea una nueva para continuar');
    expect(screen.getByLabelText('Nueva contraseña')).toHaveAttribute(
      'aria-describedby',
      'reglas-password',
    );

    const regla = screen.getByText('Mínimo 8 caracteres').closest('.regla');
    expect(regla).not.toHaveClass('cumplida');
    expect(regla).toHaveTextContent('pendiente');

    await userEvent.type(screen.getByLabelText('Nueva contraseña'), 'Secreta1');

    expect(regla).toHaveClass('cumplida');
    expect(regla).toHaveTextContent('cumplido');
    expect(regla?.querySelector('.material-symbols-outlined')).toHaveTextContent('check_circle');
  });

  it('no pide la contraseña actual: en el primer login ya se usó la temporal', async () => {
    renderizar();

    expect(screen.queryByLabelText('Contraseña actual')).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Nueva contraseña'), 'NuevaSegura1');
    await userEvent.type(screen.getByLabelText('Confirmar contraseña'), 'NuevaSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar y continuar' }));

    await waitFor(() =>
      expect(mockCambiarPassword).toHaveBeenCalledWith({ passwordNueva: 'NuevaSegura1' }),
    );
  });

  it('vuelve a ocultar al pulsar de nuevo', async () => {
    renderizar();
    const campo = screen.getByLabelText('Confirmar contraseña');

    await userEvent.click(
      screen.getByRole('button', { name: 'Mostrar confirmación de contraseña' }),
    );
    expect(campo).toHaveAttribute('type', 'text');

    await userEvent.click(
      screen.getByRole('button', { name: 'Ocultar confirmación de contraseña' }),
    );
    expect(campo).toHaveAttribute('type', 'password');
  });
});
