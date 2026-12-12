/**
 * Consola de plataforma — perfil del SUPER_ADMIN.
 *
 * La API y la sesión van mockeadas: aquí se prueba el recorrido de UI que el
 * usuario pidió (abrir perfil desde el nombre, editar datos y entrar al cambio
 * de contraseña), no la persistencia, que cubre el e2e de la API.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ColegioPlataforma,
  MeResponse,
  SolicitudRecuperacionAdminPlataforma,
} from '@eduplatform/types';
import { bannerBajaRevisado } from '@/lib/plataforma-banner';

const {
  mockListar,
  mockActualizarPerfil,
  mockCambiarPassword,
  mockDesbloquear,
  mockRecuperaciones,
} = vi.hoisted(() => ({
  mockListar: vi.fn(),
  mockActualizarPerfil: vi.fn(),
  mockCambiarPassword: vi.fn(),
  mockDesbloquear: vi.fn(),
  mockRecuperaciones: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock('@/hooks/useSesion', () => ({
  SESION_KEY: ['sesion'],
  useSesion: () => ({
    data: {
      tipo: 'plataforma',
      csrfToken: 'csrf-test',
      plataformaUsuario: {
        id: 'p-1',
        usuario: 'super@eduplatform',
        email: 'super@example.com',
        nombreCompleto: 'Súper Admin',
        rol: 'SUPER_ADMIN',
        debeCambiarPassword: false,
        fotoUrl: null,
      },
    } satisfies MeResponse,
    isError: false,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    listarColegiosPlataforma: mockListar,
    listarRecuperacionesAdminPlataforma: mockRecuperaciones,
    actualizarPerfilPlataforma: mockActualizarPerfil,
    cambiarPassword: mockCambiarPassword,
    desbloquearAdminPlataforma: mockDesbloquear,
  };
});

import PlataformaPage from '../page';

function renderizar() {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={cliente}>
      <PlataformaPage />
    </QueryClientProvider>,
  );
}

describe('PlataformaPage — perfil', () => {
  beforeEach(() => {
    mockListar.mockReset().mockResolvedValue({ colegios: [] });
    mockRecuperaciones.mockReset().mockResolvedValue([]);
    mockActualizarPerfil.mockReset();
    mockCambiarPassword.mockReset();
  });

  it('abre Mi perfil desde el nombre y no muestra el usuario de acceso', async () => {
    renderizar();
    await screen.findByRole('button', { name: 'Abrir mi perfil' });
    expect(document.querySelector('.plat-brand-mark')).toHaveAttribute('src', '/icon.svg');
    expect(screen.getByRole('button', { name: 'Abrir mi perfil' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Crear colegio' })).toHaveClass('plat-crear-btn');
    expect(screen.queryByRole('button', { name: /Exportar lista/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /En prueba/i })).not.toBeInTheDocument();
    expect(document.querySelector('.plat-metrics')).toBeNull();
    expect(screen.queryByRole('button', { name: /Gestionar/i })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Abrir mi perfil' }));

    expect(screen.getByRole('dialog', { name: 'Mi perfil' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Súper Admin');
    expect(screen.queryByLabelText('Usuario de acceso')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar contraseña' })).toBeInTheDocument();
  });

  it('guarda nombre y correo y cierra el modal', async () => {
    mockActualizarPerfil.mockResolvedValue({
      nombreCompleto: 'Nombre Nuevo',
      email: 'nuevo@example.com',
      fotoUrl: null,
    });
    renderizar();
    await screen.findByRole('button', { name: 'Abrir mi perfil' });
    await userEvent.click(screen.getByRole('button', { name: 'Abrir mi perfil' }));

    await userEvent.clear(screen.getByLabelText('Nombre completo'));
    await userEvent.type(screen.getByLabelText('Nombre completo'), 'Nombre Nuevo');
    await userEvent.clear(screen.getByLabelText('Correo de contacto'));
    await userEvent.type(screen.getByLabelText('Correo de contacto'), 'nuevo@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() =>
      expect(mockActualizarPerfil).toHaveBeenCalledWith({
        nombreCompleto: 'Nombre Nuevo',
        email: 'nuevo@example.com',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Mi perfil' })).not.toBeInTheDocument(),
    );
  });

  it('desde Mi perfil abre el modal de contraseña y enfoca la contraseña actual', async () => {
    renderizar();
    await screen.findByRole('button', { name: 'Abrir mi perfil' });
    await userEvent.click(screen.getByRole('button', { name: 'Abrir mi perfil' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));

    expect(screen.getByRole('dialog', { name: 'Cambiar contraseña' })).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña actual')).toHaveFocus();
    expect(screen.getByLabelText('Nueva contraseña')).toHaveAttribute(
      'aria-describedby',
      'plat-reglas-password',
    );
  });

  it('envía la contraseña actual y la nueva al API y cierra el modal', async () => {
    mockCambiarPassword.mockResolvedValue(undefined);
    renderizar();
    await screen.findByRole('button', { name: 'Abrir mi perfil' });
    await userEvent.click(screen.getByRole('button', { name: 'Abrir mi perfil' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));

    await userEvent.type(screen.getByLabelText('Contraseña actual'), 'Actual2026!');
    await userEvent.type(screen.getByLabelText('Nueva contraseña'), 'Nueva2026!');
    await userEvent.type(screen.getByLabelText('Confirmar nueva contraseña'), 'Nueva2026!');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    await waitFor(() =>
      expect(mockCambiarPassword).toHaveBeenCalledWith({
        passwordActual: 'Actual2026!',
        passwordNueva: 'Nueva2026!',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Cambiar contraseña' })).not.toBeInTheDocument(),
    );
  });
});

describe('PlataformaPage — solicitudes de acceso', () => {
  const solicitud: SolicitudRecuperacionAdminPlataforma = {
    id: 'r-1',
    colegioId: 'c-2',
    colegioNombre: 'Colegio UI Temporal',
    colegioCodigo: 'ui-79619100',
    usuarioId: 'a-2',
    usuario: 'admin@ui-79619100',
    nombres: 'Admin UI',
    apellidos: 'Temporal',
    emailContacto: null,
    creadaEn: '2026-11-24T16:05:00.000Z',
  };

  beforeEach(() => {
    mockListar.mockReset().mockResolvedValue({ colegios: [] });
    mockRecuperaciones.mockReset().mockResolvedValue([]);
  });

  it('muestra el aviso mínimo y despliega el detalle al revisar', async () => {
    mockRecuperaciones.mockResolvedValue([solicitud]);
    renderizar();

    const revisar = await screen.findByRole('button', { name: 'Revisar solicitudes de acceso' });
    expect(screen.getByRole('heading', { name: '1 solicitud de acceso' })).toBeInTheDocument();
    expect(screen.getByText('1 solicitud de acceso')).toBeInTheDocument();
    expect(screen.getByText(/Admin UI · Colegio UI Temporal/)).toBeInTheDocument();
    expect(revisar).toHaveAttribute('aria-expanded', 'false');
    expect(revisar).toHaveAttribute('aria-controls', 'plat-solicitudes-detalle');
    expect(
      screen.queryByRole('list', { name: 'Solicitudes de acceso pendientes' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Restablecer acceso de Admin UI Temporal' }),
    ).not.toBeInTheDocument();

    await userEvent.click(revisar);

    expect(revisar).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Ocultar solicitudes de acceso' })).toBe(revisar);
    expect(
      screen.getByRole('list', { name: 'Solicitudes de acceso pendientes' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Restablecer acceso de Admin UI Temporal' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Solicitada el/)).toBeInTheDocument();
    expect(screen.queryByText(/El enlace se muestra/)).not.toBeInTheDocument();
  });

  it('resume varias solicitudes sin listar sus nombres en el aviso', async () => {
    mockRecuperaciones.mockResolvedValue([
      solicitud,
      {
        ...solicitud,
        id: 'r-2',
        colegioId: 'c-3',
        colegioNombre: 'I.E. Santa Elena',
        colegioCodigo: 'santa-elena',
        usuarioId: 'a-3',
        usuario: 'admin@santa-elena',
        nombres: 'Ana',
        apellidos: 'Pérez',
      },
    ]);
    renderizar();

    expect(await screen.findByText('2 solicitudes de acceso')).toBeInTheDocument();
    expect(screen.getByText('2 administradores de 2 colegios')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Revisar solicitudes de acceso' }));
    expect(screen.getAllByRole('button', { name: /^Restablecer acceso de / })).toHaveLength(2);
  });
});

describe('PlataformaPage — tabla operativa', () => {
  const admin = {
    id: 'a-1',
    usuario: 'admin@juanaarias',
    nombres: 'Admin',
    apellidos: 'Juana Arias',
    emailContacto: null,
    activo: true,
    bloqueado: true,
    debeCambiarPassword: false,
    ultimoAcceso: '2026-11-25T13:00:00.000Z',
  };

  const activo: ColegioPlataforma = {
    id: 'c-1',
    codigo: 'juanaarias',
    nombre: 'I.E.T.D. Juana Arias',
    estado: 'ACTIVO',
    eliminadoEn: null,
    purgaEn: null,
    admin,
  };

  const baja: ColegioPlataforma = {
    id: 'c-2',
    codigo: 'ui-79619100',
    nombre: 'Colegio UI Temporal',
    estado: 'PENDIENTE_ELIMINACION',
    eliminadoEn: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
    purgaEn: new Date(Date.now() + 23 * 24 * 60 * 60 * 1000).toISOString(),
    admin,
  };

  const baja2: ColegioPlataforma = {
    id: 'c-3',
    codigo: 'santa-elena',
    nombre: 'I.E. Santa Elena',
    estado: 'PENDIENTE_ELIMINACION',
    eliminadoEn: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    purgaEn: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    admin,
  };

  beforeEach(() => {
    sessionStorage.clear();
    mockListar.mockReset().mockResolvedValue({ colegios: [activo, baja] });
    mockRecuperaciones.mockReset().mockResolvedValue([]);
    mockActualizarPerfil.mockReset();
    mockCambiarPassword.mockReset();
    mockDesbloquear.mockReset();
  });

  it('mantiene las acciones ocultas y las despliega al pulsar la fila o la flecha', async () => {
    renderizar();
    await screen.findByText('I.E.T.D. Juana Arias');

    const toggle = screen.getByRole('button', {
      name: 'Mostrar acciones de I.E.T.D. Juana Arias',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Reset clave' })).not.toBeInTheDocument();
    expect(document.querySelector('.plat-drawer')).toBeNull();

    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Reset clave' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desbloquear' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desbloquear' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Dar de baja' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Quitar admin' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByText('I.E.T.D. Juana Arias'));
    expect(
      screen.getByRole('button', { name: 'Mostrar acciones de I.E.T.D. Juana Arias' }),
    ).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(screen.getByText('I.E.T.D. Juana Arias'));
    expect(
      screen.getByRole('button', { name: 'Ocultar acciones de I.E.T.D. Juana Arias' }),
    ).toHaveAttribute('aria-expanded', 'true');
  });

  it('deshabilita Desbloquear cuando el admin no está bloqueado', async () => {
    mockListar.mockResolvedValue({
      colegios: [{ ...activo, admin: { ...admin, bloqueado: false } }],
    });
    renderizar();
    await screen.findByText('I.E.T.D. Juana Arias');

    await userEvent.click(
      screen.getByRole('button', { name: 'Mostrar acciones de I.E.T.D. Juana Arias' }),
    );

    const desbloquear = screen.getByRole('button', { name: 'Desbloquear' });
    expect(desbloquear).toBeDisabled();
    expect(desbloquear).toHaveAttribute('title', 'La cuenta del admin no está bloqueada');
    expect(mockDesbloquear).not.toHaveBeenCalled();
  });

  it('desbloquea al admin desde las acciones de la fila', async () => {
    mockDesbloquear.mockResolvedValue({
      usuario: 'admin@juanaarias',
      desbloqueado: true,
    });
    renderizar();
    await screen.findByText('I.E.T.D. Juana Arias');
    await userEvent.click(
      screen.getByRole('button', { name: 'Mostrar acciones de I.E.T.D. Juana Arias' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Desbloquear' }));

    await waitFor(() => expect(mockDesbloquear).toHaveBeenCalledWith('c-1'));
    expect(await screen.findByText('Cuenta de admin@juanaarias desbloqueada.')).toBeInTheDocument();
  });

  it('muestra la banda de baja programada y filtra con Revisar', async () => {
    renderizar();
    await screen.findByText('Baja programada');

    expect(screen.getByText(/Colegio UI Temporal se elimina en/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revisar la baja programada' }));

    expect(screen.getByRole('button', { name: /En baja/i })).toHaveClass('active');
    expect(screen.getByRole('button', { name: /En baja/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('Colegio UI Temporal')).toBeInTheDocument();
  });

  it('oculta la banda tras Revisar y no la repite en la misma sesión', async () => {
    const { unmount } = renderizar();
    await screen.findByText('Baja programada');

    await userEvent.click(screen.getByRole('button', { name: 'Revisar la baja programada' }));

    expect(screen.queryByText('Baja programada')).not.toBeInTheDocument();
    expect(bannerBajaRevisado()).toBe(true);

    // Simula recargar /plataforma dentro de la misma sesión: el aviso ya no vuelve.
    unmount();
    renderizar();
    await screen.findByText('Colegio UI Temporal');
    await waitFor(() => expect(screen.queryByText('Baja programada')).not.toBeInTheDocument());
  });

  it('resume varias bajas con la más próxima, sin listarlas todas', async () => {
    mockListar.mockResolvedValue({ colegios: [activo, baja, baja2] });
    renderizar();
    await screen.findByText('Bajas programadas');

    expect(screen.getByText(/La más próxima: I\.E\. Santa Elena/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revisar las 2 bajas programadas' }));

    expect(screen.getByRole('button', { name: /En baja/i })).toHaveClass('active');
  });
});
