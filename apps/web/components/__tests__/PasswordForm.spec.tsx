/** Formulario común de contraseña: validación, reglas y errores. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordForm } from '../password/PasswordForm';

const { ApiErrorMock } = vi.hoisted(() => ({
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

vi.mock('@/lib/api', () => ({ ApiError: ApiErrorMock }));

type Props = Parameters<typeof PasswordForm>[0];

function renderizar(props: Partial<Props> = {}) {
  const onGuardar = props.onGuardar ?? vi.fn().mockResolvedValue(undefined);
  render(
    <PasswordForm
      idNueva="nueva"
      idConfirmar="confirmar"
      idReglas="reglas"
      textoBoton="Guardar"
      onGuardar={onGuardar}
      {...props}
    />,
  );
  return { onGuardar };
}

async function llenar(nueva: string, confirmar: string): Promise<void> {
  await userEvent.type(screen.getByLabelText('Nueva contraseña'), nueva);
  await userEvent.type(screen.getByLabelText('Confirmar contraseña'), confirmar);
}

describe('PasswordForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('envía la contraseña cuando cumple la política y coincide', async () => {
    const { onGuardar } = renderizar();

    await llenar('NuevaSegura1', 'NuevaSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(onGuardar).toHaveBeenCalledWith('NuevaSegura1'));
  });

  it('no envía y explica cuando la política no se cumple', async () => {
    const { onGuardar } = renderizar();

    await llenar('corta', 'corta');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(
      screen.getByText('La contraseña no cumple la política de seguridad.'),
    ).toBeInTheDocument();
    expect(onGuardar).not.toHaveBeenCalled();
  });

  it('no envía y muestra el error bajo confirmación cuando no coinciden', async () => {
    const { onGuardar } = renderizar();

    await llenar('NuevaSegura1', 'OtraSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(screen.getByText('Las contraseñas no coinciden.')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirmar contraseña')).toHaveAttribute('aria-invalid', 'true');
    expect(onGuardar).not.toHaveBeenCalled();
  });

  it('muestra en un aviso el mensaje de la API', async () => {
    const onGuardar = vi
      .fn()
      .mockRejectedValue(new ApiErrorMock(500, 'INTERNAL_ERROR', 'Falla del servidor'));
    renderizar({ onGuardar });

    await llenar('NuevaSegura1', 'NuevaSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    const aviso = (await screen.findByText('Falla del servidor')).closest('.m3-toast');
    expect(aviso).toHaveClass('m3-toast--error');
  });

  it('usa el mensaje de respaldo si el fallo no es de la API', async () => {
    const onGuardar = vi.fn().mockRejectedValue(new Error('boom'));
    renderizar({ onGuardar, mensajeError: 'No se pudo cambiar la contraseña.' });

    await llenar('NuevaSegura1', 'NuevaSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    const aviso = (await screen.findByText('No se pudo cambiar la contraseña.')).closest(
      '.m3-toast',
    );
    expect(aviso).toHaveClass('m3-toast--error');
  });

  it('ejecuta la validación extra antes de enviar (token de recuperación)', async () => {
    const onGuardar = vi.fn().mockResolvedValue(undefined);
    const validar = vi.fn(() => 'El enlace no es válido.');
    renderizar({ onGuardar, validar });

    await llenar('NuevaSegura1', 'NuevaSegura1');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(validar).toHaveBeenCalledTimes(1);
    expect(screen.getByText('El enlace no es válido.')).toBeInTheDocument();
    expect(onGuardar).not.toHaveBeenCalled();
  });

  it('incluye el usuario oculto para los gestores de contraseñas', () => {
    renderizar({ usuarioCuenta: 'ana@colegio' });

    const username = document.querySelector('input[name="username"]');
    expect(username).not.toBeNull();
    expect(username).toHaveAttribute('autocomplete', 'username');
    expect(username).toHaveAttribute('readonly');
    expect(username).toHaveValue('ana@colegio');
  });

  it('enlaza el campo nuevo con las reglas', () => {
    renderizar();

    expect(screen.getByLabelText('Nueva contraseña')).toHaveAttribute('aria-describedby', 'reglas');
    expect(screen.getByRole('list', { name: 'Requisitos de la contraseña' })).toHaveAttribute(
      'id',
      'reglas',
    );
  });
});
