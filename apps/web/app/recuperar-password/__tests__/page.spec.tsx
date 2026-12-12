/** Canje del enlace de recuperación: token, validación y resultado. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockReplace, mockRestablecer, ApiErrorMock } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  mockRestablecer: vi.fn(),
  ApiErrorMock: class ApiErrorMock extends Error {
    readonly status: number;
    readonly code: string;

    constructor(status: number, code: string, message: string) {
      super(message);
      this.name = 'ApiErrorMock';
      this.status = status;
      this.code = code;
    }
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

vi.mock('@/lib/api', () => ({
  restablecerConToken: mockRestablecer,
  ApiError: ApiErrorMock,
}));

import RecuperarPasswordPage from '../page';

function abrir(token?: string) {
  const url = token === undefined ? '/recuperar-password' : `/recuperar-password?token=${token}`;
  window.history.replaceState({}, '', url);
  return render(<RecuperarPasswordPage />);
}

async function llenar(nueva: string, confirmar: string): Promise<void> {
  await userEvent.type(screen.getByLabelText('Nueva contraseña'), nueva);
  await userEvent.type(screen.getByLabelText('Confirmar contraseña'), confirmar);
}

describe('RecuperarPasswordPage', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockRestablecer.mockReset();
    mockRestablecer.mockResolvedValue({ actualizada: true });
  });

  it('muestra enlace inválido cuando falta el token y permite volver al login', async () => {
    abrir();

    expect(await screen.findByText('Enlace inválido')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Volver al login' }));
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('muestra enlace inválido cuando el token viene vacío', async () => {
    abrir('');

    expect(await screen.findByText('Enlace inválido')).toBeInTheDocument();
  });

  it('muestra el formulario con el aviso cuando hay token', async () => {
    abrir('abc');

    expect(await screen.findByLabelText('Nueva contraseña')).toBeInTheDocument();
    expect(screen.getByText('Enlace de recuperación')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar contraseña' })).toBeInTheDocument();
  });

  it('canjea el token y muestra el resultado', async () => {
    abrir('abc');

    await screen.findByLabelText('Nueva contraseña');
    await llenar('NuevaSegura1', 'NuevaSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    await waitFor(() =>
      expect(mockRestablecer).toHaveBeenCalledWith({
        token: 'abc',
        passwordNueva: 'NuevaSegura1',
      }),
    );
    expect(await screen.findByText('Contraseña actualizada')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ir al login' }));
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('muestra en el aviso el error de la API', async () => {
    mockRestablecer.mockRejectedValue(
      new ApiErrorMock(400, 'VALIDATION_ERROR', 'El enlace expiró.'),
    );
    abrir('abc');

    await screen.findByLabelText('Nueva contraseña');
    await llenar('NuevaSegura1', 'NuevaSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    expect(await screen.findByText('El enlace expiró.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Intentar de nuevo' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Volver al login' }));
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('no envía si las contraseñas no coinciden', async () => {
    abrir('abc');

    await screen.findByLabelText('Nueva contraseña');
    await llenar('NuevaSegura1', 'OtraSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    expect(screen.getByText('Las contraseñas no coinciden.')).toBeInTheDocument();
    expect(mockRestablecer).not.toHaveBeenCalled();
  });
});
