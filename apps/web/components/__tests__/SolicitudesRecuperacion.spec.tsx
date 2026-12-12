/** La temporal generada no puede desaparecer al vaciarse la lista. */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useSesion', () => ({
  useSesion: () => ({ data: { tipo: 'colegio', esAdmin: true } }),
}));

const reset = vi.fn();
vi.mock('@/hooks/useRecuperacion', () => ({
  useSolicitudesRecuperacion: () => ({
    data: [],
    isLoading: false,
    isError: false,
    error: null,
  }),
  useRestablecerSolicitud: () => ({
    data: {
      enlace: 'http://localhost:3000/recuperar-password?token=abc',
      enviado: true,
      emailContacto: 'ana@colegio.edu.co',
    },
    isPending: false,
    error: null,
    reset,
    mutateAsync: vi.fn(),
  }),
  useDescartarSolicitud: () => ({
    isPending: false,
    error: null,
    mutateAsync: vi.fn(),
  }),
}));

import { SolicitudesRecuperacion } from '../usuarios/SolicitudesRecuperacion';

describe('SolicitudesRecuperacion', () => {
  it('muestra el enlace aunque la última tarea ya no esté en la lista', () => {
    render(<SolicitudesRecuperacion />);
    expect(screen.getByText('Enlace de recuperación')).toBeInTheDocument();
    expect(
      screen.getByText('http://localhost:3000/recuperar-password?token=abc'),
    ).toBeInTheDocument();
  });
});
