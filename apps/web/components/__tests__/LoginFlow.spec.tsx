/**
 * Tests del LoginFlow unificado — la API y next/navigation van mockeados (el
 * contrato real lo cubren los e2e de la API). Se valida la máquina de estados,
 * la resolución del colegio por el código del identificador, la caché (TanStack Query)
 * y su invalidación explícita al cambiar datos del colegio.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPush, mockReplace } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockReplace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

vi.mock('@/lib/api', () => {
  class ApiErrorMock extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
      message: string,
      readonly details?: unknown,
    ) {
      super(message);
      this.name = 'ApiError';
    }
  }
  return {
    ApiError: ApiErrorMock,
    claveCodigo: (codigo: string) => ['contexto-colegio', `cod:${codigo.toLowerCase()}`] as const,
    getContextoColegio: vi.fn(),
    iniciarSesion: vi.fn(),
    solicitarRecuperacion: vi.fn(),
  };
});

import { ApiError, getContextoColegio, iniciarSesion, solicitarRecuperacion } from '@/lib/api';
import { LoginFlow } from '../login/LoginFlow';
import type { ContextoConSede } from '@/lib/api';

const contexto: ContextoConSede = {
  codigo: 'colegio-norte',
  nombre: 'Colegio Norte',
  codigoDane: '105001001234',
  logoUrl: null,
  primaryColor: null,
  secondaryColor: null,
  tertiaryColor: null,
  palette: null,
  municipio: 'Plato',
  departamento: 'Magdalena',
  estado: 'ACTIVO',
};

// Usuario de prueba: el paso 1 resuelve el colegio por el código del sufijo.
const EMAIL = 'maria@colegio-norte';

function nuevoCliente(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

/** Render del flujo con un QueryClient de prueba (compartible entre renders). */
function renderFlow(cliente?: QueryClient): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={cliente ?? nuevoCliente()}>
      <LoginFlow />
    </QueryClientProvider>,
  );
}

function loginOk(debeCambiarPassword: boolean) {
  return {
    tipo: 'colegio' as const,
    usuario: {
      id: 'u1',
      usuario: EMAIL,
      emailContacto: null,
      nombres: 'María',
      apellidos: 'López',
      esAdmin: false,
      debeCambiarPassword,
    },
    colegio: {
      id: 'c1',
      nombre: 'Colegio Norte',
      codigoDane: '105001001234',
      primaryColor: null,
      secondaryColor: null,
      tertiaryColor: null,
      palette: null,
    },
    csrfToken: 'csrf-test',
    sessionToken: 'token-de-prueba',
  };
}

/** Paso 1: escribe el usuario y espera a que el colegio quede resuelto. */
async function identificar(valor: string): Promise<void> {
  const campo = screen.getByLabelText(/^nombre de usuario/i);
  // Limpiar primero: al volver del paso 2 el campo conserva el valor anterior.
  await userEvent.clear(campo);
  await userEvent.type(campo, valor);
  await userEvent.click(screen.getByRole('button', { name: /continuar|buscando tu colegio/i }));
  await screen.findByText(/entrando como/i);
}

describe('LoginFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getContextoColegio).mockResolvedValue(contexto);
    vi.mocked(iniciarSesion).mockResolvedValue(loginOk(false));
    vi.mocked(solicitarRecuperacion).mockResolvedValue({ recibida: true });
  });

  it('muestra la barra de pasos y abre el modal público de certificados', async () => {
    renderFlow();

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByText('Paso 1 de 2')).toBeInTheDocument();
    expect(screen.getByText('Usuario')).toBeInTheDocument();

    const abrir = screen.getByRole('button', { name: /verificar un certificado/i });
    expect(abrir).toHaveAttribute('aria-haspopup', 'dialog');
    await userEvent.click(abrir);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('el pie de verificación desaparece al pasar al paso 2', async () => {
    renderFlow();
    expect(screen.getByRole('button', { name: /verificar un certificado/i })).toBeInTheDocument();

    await identificar(EMAIL);

    expect(
      screen.queryByRole('button', { name: /verificar un certificado/i }),
    ).not.toBeInTheDocument();
    // El paso 2 conserva un encabezado para la navegación por headings.
    expect(screen.getByRole('heading', { name: 'Contraseña' })).toBeInTheDocument();
  });

  it('sin código en el enlace resuelve el colegio por el sufijo del usuario', async () => {
    renderFlow();
    expect(screen.getByText('EduPlatform')).toBeInTheDocument();

    await identificar(EMAIL);

    expect(vi.mocked(getContextoColegio)).toHaveBeenCalledWith('colegio-norte');
    expect(screen.getByText('Colegio Norte')).toBeInTheDocument();
    expect(screen.getByText('DANE 105001001234')).toBeInTheDocument();
  });

  it('colegio sin nombre todavía → la cabecera sigue siendo EduPlatform', async () => {
    vi.mocked(getContextoColegio).mockResolvedValue({
      ...contexto,
      nombre: '',
      codigoDane: '',
    });

    renderFlow();
    await identificar(EMAIL);

    // El chip dice «entrando como …» pero el nombre visible no queda vacío.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('EduPlatform');
    expect(screen.getByText('Plataforma escolar')).toBeInTheDocument();
    // La cabecera de la plataforma lleva su icono, no las iniciales «EP».
    expect(screen.queryByText('EP')).toBeNull();
    expect(document.querySelector('.brand-logo--marca img')).toHaveAttribute('src', '/icon.svg');
  });

  it('la plataforma conserva el icono de EduPlatform en el paso 2', async () => {
    renderFlow();

    await userEvent.type(screen.getByLabelText(/^nombre de usuario/i), 'admin@eduplatform');
    await userEvent.click(screen.getByRole('button', { name: /continuar/i }));

    await screen.findByText(/entrando como/i);
    expect(getContextoColegio).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('EduPlatform');
    expect(document.querySelector('.brand-logo--marca img')).toHaveAttribute('src', '/icon.svg');
  });

  it('el colegio sale del sufijo del usuario', async () => {
    vi.mocked(getContextoColegio).mockResolvedValue({
      ...contexto,
      nombre: 'I.E.T.D. Juana Arias',
    });

    renderFlow();
    await identificar('maria@juanaarias');

    // El sufijo `juanaarias` es el colegio: no se consulta por dominio.
    expect(getContextoColegio).toHaveBeenCalledWith('juanaarias');

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'ClaveSegura123',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() =>
      expect(iniciarSesion).toHaveBeenCalledWith(
        expect.objectContaining({ usuario: 'maria@juanaarias' }),
      ),
    );
    // Sin enlace no se manda la pista del código.
    expect(vi.mocked(iniciarSesion).mock.calls[0]?.[0]).not.toHaveProperty('codigo');
  });

  it('el paso 1 valida el nombre de usuario antes de consultar', async () => {
    renderFlow();
    await userEvent.click(screen.getByRole('button', { name: /continuar/i }));
    expect(await screen.findByText('Ingresa tu nombre de usuario.')).toBeInTheDocument();

    // 'ab' no llega a 3 caracteres: es el mínimo del identificador.
    await userEvent.type(screen.getByLabelText(/^nombre de usuario/i), 'ab');
    await userEvent.click(screen.getByRole('button', { name: /continuar/i }));
    expect(
      await screen.findByText('Revisa el usuario: 3–24 caracteres antes de @'),
    ).toBeInTheDocument();
    expect(vi.mocked(getContextoColegio)).not.toHaveBeenCalled();
  });

  it('usuario de un colegio inexistente (404) → error en el campo, sin avanzar', async () => {
    vi.mocked(getContextoColegio).mockRejectedValue(
      new ApiError(
        404,
        'NOT_FOUND',
        'No encontramos un colegio registrado con ese dominio de correo',
      ),
    );
    renderFlow();
    await userEvent.type(screen.getByLabelText(/^nombre de usuario/i), 'alguien@desconocido');
    await userEvent.click(screen.getByRole('button', { name: /continuar/i }));

    expect(
      await screen.findByText('No encontramos ningún colegio para ese usuario.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/entrando como/i)).not.toBeInTheDocument();
  });

  it('el formulario de contraseña incluye un campo de usuario oculto (gestores de contraseñas)', async () => {
    const { container } = renderFlow();
    await identificar(EMAIL);

    // Chrome/Dashlane exigen el usuario en el mismo <form> que la contraseña.
    const usuario = container.querySelector<HTMLInputElement>('input[name="username"]');
    expect(usuario).not.toBeNull();
    expect(usuario?.value).toBe(EMAIL);
    expect(usuario?.hidden).toBe(true);
  });

  it('login exitoso → redirige a /dashboard', async () => {
    renderFlow();
    await identificar(EMAIL);

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'ClaveSegura123',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/dashboard'));
    expect(vi.mocked(iniciarSesion)).toHaveBeenCalledWith({
      usuario: EMAIL,
      password: 'ClaveSegura123',
      rememberMe: false,
    });
  });

  it('el colegio conserva la opción de mantener sesión', async () => {
    renderFlow();
    await identificar(EMAIL);

    expect(screen.getByText('Mantener sesión')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Mantener sesión'));
    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'ClaveSegura123',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() =>
      expect(vi.mocked(iniciarSesion)).toHaveBeenCalledWith(
        expect.objectContaining({ usuario: EMAIL, rememberMe: true }),
      ),
    );
  });

  it('la plataforma no ofrece mantener sesión y no manda rememberMe', async () => {
    vi.mocked(iniciarSesion).mockResolvedValue({
      tipo: 'plataforma',
      plataformaUsuario: {
        id: 'p1',
        usuario: 'super',
        email: 'super@example.com',
        nombreCompleto: 'Súper Admin',
        rol: 'SUPER_ADMIN',
        debeCambiarPassword: false,
        fotoUrl: null,
      },
      csrfToken: 'csrf-test',
    });

    renderFlow();
    await identificar('super@eduplatform');

    expect(screen.queryByText('Mantener sesión')).not.toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'SuperSegura123!',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() =>
      expect(vi.mocked(iniciarSesion)).toHaveBeenCalledWith(
        expect.objectContaining({ usuario: 'super@eduplatform', rememberMe: false }),
      ),
    );
  });

  it('al entrar se tira la sesión cacheada: no queda la del usuario anterior', async () => {
    const cliente = nuevoCliente();
    // Sesión vieja en caché (p. ej. otro usuario del mismo equipo).
    cliente.setQueryData(['sesion'], { tipo: 'colegio', usuario: { id: 'viejo' } });
    renderFlow(cliente);
    await identificar(EMAIL);

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'ClaveSegura123',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/dashboard'));
    // Se borra (no se invalida): el panel la vuelve a pedir y nunca pinta la ajena.
    expect(cliente.getQueryData(['sesion'])).toBeUndefined();
  });

  it('el código reservado eduplatform no resuelve colegio y entra a /plataforma', async () => {
    vi.mocked(iniciarSesion).mockResolvedValue({
      tipo: 'plataforma',
      plataformaUsuario: {
        id: 'p1',
        usuario: 'super',
        email: 'super@example.com',
        nombreCompleto: 'Súper Admin',
        rol: 'SUPER_ADMIN',
        debeCambiarPassword: false,
        fotoUrl: null,
      },
      csrfToken: 'csrf-test',
    });
    renderFlow();
    await identificar('super@eduplatform');
    expect(getContextoColegio).not.toHaveBeenCalled();

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'SuperSegura123!',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/plataforma'));
  });

  it('la temporal del SUPER_ADMIN también fuerza /cambiar-password', async () => {
    vi.mocked(iniciarSesion).mockResolvedValue({
      tipo: 'plataforma',
      plataformaUsuario: {
        id: 'p1',
        usuario: 'super',
        email: 'super@example.com',
        nombreCompleto: 'Súper Admin',
        rol: 'SUPER_ADMIN',
        debeCambiarPassword: true,
        fotoUrl: null,
      },
      csrfToken: 'csrf-test',
    });
    renderFlow();
    await identificar('super@eduplatform');

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'Temporal123',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/cambiar-password'));
  });

  it('primer login (debeCambiarPassword) → redirige a /cambiar-password', async () => {
    vi.mocked(iniciarSesion).mockResolvedValue(loginOk(true));
    renderFlow();
    await identificar(EMAIL);

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'Temporal123',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/cambiar-password'));
  });

  it('credenciales inválidas → error en el campo, sin navegar', async () => {
    vi.mocked(iniciarSesion).mockRejectedValue(
      new ApiError(401, 'INVALID_CREDENTIALS', 'Usuario o contraseña incorrectos'),
    );
    renderFlow();
    await identificar(EMAIL);

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'MalaClave999',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    expect(await screen.findByText('Usuario o contraseña incorrectos.')).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('una contraseña corta se manda igual: la política de 8 no es del login', async () => {
    vi.mocked(iniciarSesion).mockRejectedValue(
      new ApiError(401, 'INVALID_CREDENTIALS', 'Usuario o contraseña incorrectos'),
    );
    renderFlow();
    await identificar(EMAIL);

    await userEvent.type(screen.getByLabelText(/^contraseña/i, { selector: 'input' }), 'corta');
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    // Antes el cliente la frenaba con «al menos 8 caracteres» y una cuenta
    // importada con clave corta no podía entrar nunca.
    await waitFor(() =>
      expect(vi.mocked(iniciarSesion)).toHaveBeenCalledWith(
        expect.objectContaining({ password: 'corta' }),
      ),
    );
    expect(await screen.findByText('Usuario o contraseña incorrectos.')).toBeInTheDocument();
  });

  it('cuenta bloqueada (423) → muestra la tarjeta de bloqueo', async () => {
    vi.mocked(iniciarSesion).mockRejectedValue(
      new ApiError(423, 'ACCOUNT_LOCKED', 'Cuenta bloqueada temporalmente'),
    );
    renderFlow();
    await identificar(EMAIL);

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'OtraClave999',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    expect(await screen.findByText('Cuenta bloqueada')).toBeInTheDocument();
    expect(screen.getByText(/15 minutos/i)).toBeInTheDocument();
    expect(
      screen.getByText(/contacta al administrador de tu colegio o de la plataforma/i),
    ).toBeInTheDocument();

    // Salir del bloqueo devuelve la tarjeta al inicio, no al paso 2: el
    // bloqueo sigue vigente y reintentar ahí solo produciría otro 423.
    await userEvent.click(screen.getByRole('button', { name: /^entendido$/i }));
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByLabelText(/^nombre de usuario/i)).toHaveValue('');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('EduPlatform');
    expect(screen.queryByLabelText(/^contraseña/i)).toBeNull();
  });

  it('un 429 en el login se muestra como toast, no como banner', async () => {
    vi.mocked(iniciarSesion).mockRejectedValue(
      new ApiError(
        429,
        'RATE_LIMITED',
        'Demasiados intentos. Espera un minuto e intenta de nuevo.',
      ),
    );
    renderFlow();
    await identificar(EMAIL);

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'OtraClave999',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    const aviso = (
      await screen.findByText('Demasiados intentos. Espera un minuto e intenta de nuevo.')
    ).closest('.m3-toast');
    expect(aviso).toHaveClass('m3-toast--error');
    expect(document.querySelector('.m3-banner')).toBeNull();
  });

  it('abre la recuperación en un modal y crea la solicitud sin sacar al usuario del login', async () => {
    renderFlow();
    await identificar(EMAIL);

    await userEvent.click(screen.getByRole('button', { name: /olvidaste.*contraseña/i }));
    expect(
      await screen.findByRole('dialog', { name: /recuperar contraseña/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Te enviaremos un enlace al correo de tu cuenta/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^enviar enlace$/i }));
    expect(await screen.findByText(/Revisa tu correo/i)).toBeInTheDocument();
    expect(solicitarRecuperacion).toHaveBeenCalledWith(EMAIL);

    await userEvent.click(screen.getByRole('button', { name: /^entendido$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Te enviaremos un enlace al correo de tu cuenta/i),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/entrando como/i)).toBeInTheDocument();
  });

  it('la recuperación muestra el mensaje real de un 429', async () => {
    vi.mocked(solicitarRecuperacion).mockRejectedValue(
      new ApiError(
        429,
        'RATE_LIMITED',
        'Demasiados intentos. Espera un minuto e intenta de nuevo.',
      ),
    );
    renderFlow();
    await identificar(EMAIL);

    await userEvent.click(screen.getByRole('button', { name: /olvidaste.*contraseña/i }));
    await userEvent.click(screen.getByRole('button', { name: /^enviar enlace$/i }));

    const aviso = (
      await screen.findByText('Demasiados intentos. Espera un minuto e intenta de nuevo.')
    ).closest('.m3-toast');
    expect(aviso).toHaveClass('m3-toast--error');
    // El modal sigue abierto y el aviso ya no vive dentro del formulario.
    expect(screen.getByRole('dialog', { name: /recuperar contraseña/i })).toBeInTheDocument();
    expect(document.querySelector('.login-recuperacion-error')).toBeNull();
    expect(screen.queryByText(/No pudimos enviar la solicitud/i)).toBeNull();
  });

  it('usa la caché: identificar dos veces el mismo dominio consulta una sola vez', async () => {
    const cliente = nuevoCliente();
    const primera = renderFlow(cliente);
    await identificar(EMAIL);
    primera.unmount();

    renderFlow(cliente);
    await identificar(EMAIL);
    expect(vi.mocked(getContextoColegio)).toHaveBeenCalledTimes(1);
  });

  it('al invalidar el contexto se vuelve a consultar (cambio de color del colegio)', async () => {
    const cliente = nuevoCliente();
    renderFlow(cliente);
    await identificar(EMAIL);
    expect(vi.mocked(getContextoColegio)).toHaveBeenCalledTimes(1);

    // El colegio cambió su color: el módulo de colegios invalida la caché…
    vi.mocked(getContextoColegio).mockResolvedValue({ ...contexto, primaryColor: '#a3331a' });
    await act(async () => {
      await cliente.invalidateQueries({ queryKey: ['contexto-colegio'] });
    });

    // …y la siguiente identificación ya trae el valor nuevo, sin esperar TTL.
    await userEvent.click(screen.getByRole('button', { name: /cambiar usuario/i }));
    await identificar(EMAIL);
    expect(vi.mocked(getContextoColegio)).toHaveBeenCalledTimes(2);
  });

  it('al volver a cambiar usuario se borra el colegio y su branding', async () => {
    renderFlow();
    await identificar(EMAIL);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Colegio Norte');

    await userEvent.click(screen.getByRole('button', { name: /cambiar usuario/i }));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('EduPlatform');
    expect(screen.queryByText('Colegio Norte')).toBeNull();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    // El botón devuelve la tarjeta al estado inicial, incluido el usuario.
    expect(screen.getByLabelText(/^nombre de usuario/i)).toHaveValue('');
    expect(screen.getByLabelText(/^nombre de usuario/i)).toHaveFocus();
  });

  it.each([
    ['SUSPENDIDO', 'El acceso está suspendido. Contacta a soporte.'],
    ['PENDIENTE_ELIMINACION', 'El colegio está en proceso de eliminación. Contacta a soporte.'],
  ] as const)(
    'un colegio %s se queda en el paso 1 y no pide contraseña',
    async (estado, mensaje) => {
      vi.mocked(getContextoColegio).mockResolvedValue({ ...contexto, estado });

      renderFlow();
      await userEvent.type(screen.getByLabelText(/^nombre de usuario/i), EMAIL);
      await userEvent.click(screen.getByRole('button', { name: /continuar/i }));

      expect(await screen.findByText('Colegio no disponible')).toBeInTheDocument();
      expect(screen.getByText(mensaje)).toBeInTheDocument();
      expect(screen.queryByLabelText(/^contraseña/i)).toBeNull();
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
      expect(iniciarSesion).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['SUSPENDIDO', 'El colegio está suspendido. Contacta a soporte.'],
    ['PENDIENTE_ELIMINACION', 'El colegio está en proceso de eliminación. Contacta a soporte.'],
  ] as const)(
    'si el colegio pasa a %s después del paso 1, vuelve al paso 1 con banner',
    async (_estado, mensajeApi) => {
      vi.mocked(iniciarSesion).mockRejectedValue(
        new ApiError(403, 'TENANT_INACTIVE', mensajeApi, { estado: _estado }),
      );

      renderFlow();
      await identificar(EMAIL);
      await userEvent.type(
        screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
        'ClaveSegura1',
      );
      await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

      expect(await screen.findByText('Colegio no disponible')).toBeInTheDocument();
      expect(
        screen.getByText(
          mensajeApi.includes('eliminación')
            ? 'El colegio está en proceso de eliminación. Contacta a soporte.'
            : 'El acceso está suspendido. Contacta a soporte.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/^contraseña/i)).toBeNull();
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
      expect(document.querySelector('.m3-toast')).toBeNull();
    },
  );

  it('limita la longitud de usuario, contraseña y código de verificación', async () => {
    renderFlow();
    expect(screen.getByLabelText(/^nombre de usuario/i)).toHaveAttribute('maxlength', '64');

    await userEvent.click(screen.getByRole('button', { name: /verificar un certificado/i }));
    expect(await screen.findByLabelText(/código de verificación/i)).toHaveAttribute(
      'maxlength',
      '12',
    );
    await userEvent.keyboard('{Escape}');

    await identificar(EMAIL);
    expect(screen.getByLabelText(/^contraseña/i, { selector: 'input' })).toHaveAttribute(
      'maxlength',
      '32',
    );
  });

  it('no deja cambiar de usuario mientras el login está en vuelo', async () => {
    vi.mocked(iniciarSesion).mockImplementation(() => new Promise(() => undefined));
    renderFlow();
    await identificar(EMAIL);

    await userEvent.type(
      screen.getByLabelText(/^contraseña/i, { selector: 'input' }),
      'OtraClave999',
    );
    await userEvent.click(screen.getByRole('button', { name: /ingresar/i }));

    expect(screen.getByRole('button', { name: /cambiar usuario/i })).toBeDisabled();
  });
});
