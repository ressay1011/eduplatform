'use client';

/**
 * LoginFlow — ÚNICO punto de entrada para todos los colegios.
 *
 * Paso 1: el usuario. El colegio sale de lo que va después de la `@`
 * (`admin@juanaarias`): la API resuelve su contexto público y se aplican su
 * logo y colores antes de pedir la contraseña. El resultado se guarda en la
 * caché de TanStack Query: si el colegio cambia su color, `invalidateQueries`
 * lo refresca de inmediato (sin esperar TTL ni ventanas de 60s).
 * Paso 2: contraseña. La API emite la cookie httpOnly con la sesión.
 */
import { useCallback, useEffect, useState, type SyntheticEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  CODIGO_PLATAFORMA,
  ErrorCodes,
  EstadoColegio,
  esCodigoPlataforma,
  sufijoDeUsuario,
} from '@eduplatform/types';
import { BrandHeader } from '@/components/BrandHeader';
import { ErrorBanner } from '@/components/ErrorBanner';
import { LoginStepBar } from '@/components/login/LoginStepBar';
import { RecuperarPasswordModal } from '@/components/login/RecuperarPasswordModal';
import { VerificarCertificadoModal } from '@/components/login/VerificarCertificadoModal';
import { M3Button } from '@/components/M3Button';
import { MostrarPassword } from '@/components/MostrarPassword';
import { PaperBg } from '@/components/PaperBg';
import { TextField } from '@/components/TextField';
import { Toast } from '@/components/Toast';
import { SESION_KEY } from '@/hooks/useSesion';
import {
  ApiError,
  claveCodigo,
  getContextoColegio,
  iniciarSesion,
  type ContextoConSede,
} from '@/lib/api';
import { aplicarBranding, aplicarPaleta, guardarPaleta, limpiarPaleta } from '@/lib/branding';
import { inicialesDe } from '@/lib/iniciales';
import { reiniciarBannerBaja } from '@/lib/plataforma-banner';
import { esUsuarioValido } from '@/lib/validacion';

/**
 * Fase del login: qué está pasando ahora, no qué se ha escrito.
 *   usuario       → paso 1, esperando el identificador
 *   identificando → paso 1, resolviendo el colegio del sufijo
 *   password      → paso 2, esperando la contraseña
 *   enviando      → paso 2, esperando la respuesta del login
 *   bloqueada     → cuenta bloqueada (ocupa la tarjeta entera)
 */
type FaseLogin = 'usuario' | 'identificando' | 'password' | 'enviando' | 'bloqueada';

/** Lee el estado del colegio desde `error.details`; no infiere por el texto. */
function estadoDeError(details: unknown): EstadoColegio | null {
  if (typeof details !== 'object' || details === null) return null;
  const estado: unknown = Reflect.get(details, 'estado');
  if (estado === EstadoColegio.SUSPENDIDO) return EstadoColegio.SUSPENDIDO;
  if (estado === EstadoColegio.PENDIENTE_ELIMINACION) {
    return EstadoColegio.PENDIENTE_ELIMINACION;
  }
  return null;
}

/**
 * Contexto de marca del código reservado `eduplatform`: el SUPER_ADMIN entra
 * por el MISMO formulario, pero no hay colegio que resolver ni branding que
 * pintar. Se usa un contexto neutro para no llamar a `contexto-colegio`.
 */
const CONTEXTO_PLATAFORMA: ContextoConSede = {
  codigo: CODIGO_PLATAFORMA,
  nombre: 'EduPlatform',
  codigoDane: '',
  logoUrl: null,
  primaryColor: null,
  secondaryColor: null,
  tertiaryColor: null,
  palette: null,
  municipio: '',
  departamento: '',
  estado: EstadoColegio.ACTIVO,
};

/** Mensajes visibles, por campo. Antes eran varios `useState` sueltos. */
interface AvisosLogin {
  /** Error bajo el campo de usuario (paso 1). */
  usuario: string | null;
  /** Error bajo el campo de contraseña (paso 2). */
  contrasena: string | null;
}

const AVISOS_VACIOS: AvisosLogin = {
  usuario: null,
  contrasena: null,
};

export function LoginFlow() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [colegio, setColegio] = useState<ContextoConSede | null>(null);
  const [colegioNoDisponible, setColegioNoDisponible] = useState<EstadoColegio | null>(null);
  const [recordarme, setRecordarme] = useState(false);
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [verificacionAbierta, setVerificacionAbierta] = useState(false);
  const [recuperacionAbierta, setRecuperacionAbierta] = useState(false);

  /**
   * Una sola fase y un solo objeto de avisos. Antes eran siete `useState`
   * (`identificando`, `enviando`, `bloqueada` y cuatro mensajes) que permitían
   * combinaciones imposibles —«bloqueada» y «enviando» a la vez— y obligaban a
   * recordar cuál limpiar en cada rama. El paso se deduce de la fase.
   */
  const [fase, setFase] = useState<FaseLogin>('usuario');
  const [avisos, setAvisos] = useState<AvisosLogin>(AVISOS_VACIOS);
  const [toast, setToast] = useState<string | null>(null);

  const paso: 1 | 2 = fase === 'usuario' || fase === 'identificando' ? 1 : 2;
  const bloqueada = fase === 'bloqueada';
  const identificando = fase === 'identificando';
  const enviando = fase === 'enviando';
  const esPlataforma = colegio?.codigo === CODIGO_PLATAFORMA;

  const cerrarVerificacion = useCallback(() => {
    setVerificacionAbierta(false);
  }, []);

  const cerrarRecuperacion = useCallback(() => {
    setRecuperacionAbierta(false);
  }, []);

  /**
   * Devuelve la tarjeta a su estado inicial: paso 1, campos vacíos, sin colegio
   * ni branding y sin avisos. Se usa al cambiar de usuario y al salir de la
   * tarjeta de cuenta bloqueada.
   */
  const volverAlInicio = useCallback(() => {
    setFase('usuario');
    setUsuario('');
    setPassword('');
    setColegio(null);
    setColegioNoDisponible(null);
    setRecordarme(false);
    setMostrarPassword(false);
    limpiarPaleta();
    setAvisos(AVISOS_VACIOS);
    setToast(null);
  }, []);

  /** Limpia el mensaje de un campo sin tocar los demás. */
  function limpiarAviso(campo: 'usuario' | 'contrasena'): void {
    setAvisos((actual) => (actual[campo] === null ? actual : { ...actual, [campo]: null }));
  }

  // Foco inicial en el correo: el login es de una sola entrada, así que el
  // usuario puede empezar a escribir sin hacer clic (y los lectores de
  // pantalla anuncian el campo). `autoFocus` de React no siempre se aplica
  // tras la hidratación; el efecto es determinista. También devuelve el foco
  // al campo cuando se vuelve al paso 1.
  useEffect(() => {
    if (fase === 'usuario') document.getElementById('usuario')?.focus();
  }, [fase]);

  /**
   * Paso 1: valida el nombre de usuario y resuelve su colegio por el sufijo
   * (`admin@juanaarias` → `juanaarias`), aplicando el branding antes del paso 2.
   */
  const onEnviarPaso1 = useCallback(
    async (e: SyntheticEvent<HTMLFormElement>) => {
      e.preventDefault();
      const valor = usuario.trim().toLowerCase();
      if (valor === '') {
        setAvisos((actual) => ({ ...actual, usuario: 'Ingresa tu nombre de usuario.' }));
        return;
      }
      if (!esUsuarioValido(valor)) {
        setAvisos((actual) => ({
          ...actual,
          usuario: 'Revisa el usuario: 3–24 caracteres antes de @',
        }));
        return;
      }

      setAvisos((actual) => ({ ...actual, usuario: null }));
      setToast(null);

      // El colegio sale del propio usuario:
      // `admin@juanaArias` → colegio `juanaArias`.
      const sufijo = sufijoDeUsuario(valor);
      if (sufijo === null) {
        setAvisos((actual) => ({
          ...actual,
          usuario: 'Escribe tu usuario con el colegio: por ejemplo maria@sanjose.',
        }));
        return;
      }

      // El código reservado `eduplatform` no tiene colegio: se salta la
      // resolución del contexto y se va directo a la contraseña.
      if (esCodigoPlataforma(sufijo)) {
        setRecordarme(false);
        setColegioNoDisponible(null);
        setColegio(CONTEXTO_PLATAFORMA);
        setFase('password');
        return;
      }

      setFase('identificando');
      try {
        // `query()` sustituye a `fetchQuery` (deprecado en v5.107).
        const contexto = await queryClient.query({
          queryKey: claveCodigo(sufijo),
          queryFn: () => getContextoColegio(sufijo),
          staleTime: 5 * 60_000,
          // Un 404 (código sin colegio) no se reintenta: no es transitorio.
          retry: false,
        });
        if (contexto.palette !== null) {
          aplicarPaleta(contexto.palette);
          guardarPaleta(contexto.codigo, contexto.palette);
        } else {
          // Colegio sin colores propios: mandan los tokens por defecto.
          aplicarBranding(contexto.primaryColor, contexto.codigo);
        }
        setColegio(contexto);
        // Un colegio suspendido o en baja no llega a pedir la contraseña: el
        // API lo rechazaría igual y el usuario habría escrito la clave para
        // nada. Se queda en el paso 1 para que pueda corregir el usuario.
        if (contexto.estado !== EstadoColegio.ACTIVO) {
          setColegioNoDisponible(contexto.estado);
          setFase('usuario');
          return;
        }
        setColegioNoDisponible(null);
        setFase('password');
      } catch (err) {
        setFase('usuario');
        if (err instanceof ApiError && err.status === 404) {
          setAvisos((actual) => ({
            ...actual,
            usuario: 'No encontramos ningún colegio para ese usuario.',
          }));
        } else if (err instanceof ApiError) {
          setToast(err.message);
        } else {
          setToast('No pudimos verificar tu colegio. Intenta de nuevo.');
        }
      }
    },
    [usuario, queryClient],
  );

  const onEnviarPaso2 = useCallback(
    async (e: SyntheticEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (password === '') {
        setAvisos((actual) => ({ ...actual, contrasena: 'Ingresa tu contraseña.' }));
        return;
      }
      // Aquí no se valida longitud: el mínimo de 8 es la política de creación y
      // una cuenta con una clave más corta (importada) también tiene que poder
      // entrar. Quien decide es la API, que compara con bcrypt.
      setFase('enviando');
      setToast(null);
      try {
        const respuesta = await iniciarSesion({
          usuario: usuario.trim(),
          password,
          // La plataforma no tiene sesión persistente: aunque el estado local
          // venga de un flujo de colegio, nunca se manda «recordarme».
          rememberMe: esPlataforma ? false : recordarme,
        });
        // La sesión anterior no puede sobrevivir a la navegación: se tira la
        // caché (sincrónico) y el panel la vuelve a pedir al montar. Antes se
        // esperaba a `/me` aquí, con el botón en «Ingresando…» ~200 ms de más, y
        // un `invalidateQueries` sin espera dejaría pintar la sesión cacheada
        // del usuario anterior mientras llega la nueva.
        queryClient.removeQueries({ queryKey: SESION_KEY });
        if (respuesta.tipo === 'plataforma') {
          reiniciarBannerBaja();
          router.push(
            respuesta.plataformaUsuario.debeCambiarPassword ? '/cambiar-password' : '/plataforma',
          );
          return;
        }
        router.push(respuesta.usuario.debeCambiarPassword ? '/cambiar-password' : '/dashboard');
      } catch (err) {
        if (err instanceof ApiError && err.code === ErrorCodes.TENANT_INACTIVE) {
          // El colegio estaba ACTIVO cuando se resolvió el paso 1, pero se
          // suspendió o entró en baja antes de enviar la contraseña. El API
          // vuelve a comprobarlo: se regresa al paso 1 con el banner
          // persistente, no con un toast que deja al usuario en un paso 2
          // imposible de completar. Se tira el contexto cacheado para que la
          // próxima identificación consulte el estado real.
          const sufijo = sufijoDeUsuario(usuario.trim().toLowerCase());
          if (sufijo !== null) {
            queryClient.removeQueries({ queryKey: claveCodigo(sufijo) });
          }
          setColegioNoDisponible(estadoDeError(err.details) ?? EstadoColegio.SUSPENDIDO);
          setPassword('');
          setAvisos(AVISOS_VACIOS);
          setFase('usuario');
          setToast(null);
          return;
        }
        if (err instanceof ApiError && err.code === ErrorCodes.ACCOUNT_LOCKED) {
          setFase('bloqueada');
          return;
        }
        // Cualquier otro fallo devuelve al paso 2 con el mensaje que toque.
        setFase('password');
        if (err instanceof ApiError && err.code === ErrorCodes.INVALID_CREDENTIALS) {
          setAvisos((actual) => ({ ...actual, contrasena: 'Usuario o contraseña incorrectos.' }));
        } else if (err instanceof ApiError && err.code === ErrorCodes.VALIDATION_ERROR) {
          // Defensa extra: si el contrato cambia, se muestra en el campo.
          setAvisos((actual) => ({
            ...actual,
            contrasena: 'Revisa la contraseña e intenta de nuevo.',
          }));
        } else if (err instanceof ApiError) {
          setToast(err.message);
        } else {
          setToast('Ocurrió un error inesperado. Intenta de nuevo.');
        }
      }
    },
    [password, usuario, recordarme, esPlataforma, router, queryClient],
  );

  // Un colegio recién entregado aún no tiene nombre: hasta que lo tenga, el
  // login se presenta como EduPlatform para no dejar la cabecera vacía. La
  // plataforma (`@eduplatform`) también es EduPlatform aunque su contexto
  // traiga nombre: debe conservar el icono, no caer en las iniciales «E».
  const nombreColegio = colegio?.nombre.trim() ?? '';
  const esMarcaPlataforma = esPlataforma || nombreColegio === '';
  const nombreVisible = esMarcaPlataforma ? 'EduPlatform' : nombreColegio;
  const iniciales = esMarcaPlataforma ? 'EP' : inicialesDe(nombreColegio);
  /**
   * La marca de la plataforma sustituye a las iniciales. Con un colegio real
   * se muestran sus iniciales (los logos de colegio aún no se suben desde la app).
   */
  const marcaUrl = esMarcaPlataforma ? '/icon.svg' : null;

  return (
    <>
      <PaperBg />
      <main
        className="stage"
        id="contenido-principal"
        inert={verificacionAbierta || recuperacionAbierta}
      >
        <div
          className={`stage-card login-card${paso === 2 && !bloqueada ? ' login-card--sin-pie' : ''} fade`}
        >
          {bloqueada ? (
            <section aria-labelledby="bloqueada-titulo" className="locked-card">
              <div className="locked-icon" aria-hidden="true">
                <span className="material-symbols-outlined">lock</span>
              </div>
              <h1 id="bloqueada-titulo" className="m3-headline-small locked-titulo">
                Cuenta bloqueada
              </h1>
              <p className="m3-body-medium locked-bajada">
                Por seguridad, bloqueamos esta cuenta tras varios intentos fallidos.
              </p>
              <div className="locked-info">
                <p className="m3-body-medium locked-nota">
                  El bloqueo se levanta automáticamente en <strong>15 minutos</strong> o contacta al
                  administrador de tu colegio o de la plataforma.
                </p>
              </div>
              <M3Button grande className="full-width" onClick={volverAlInicio}>
                Entendido
              </M3Button>
            </section>
          ) : (
            <>
              <BrandHeader
                nombre={nombreVisible}
                codigoDane={colegio !== null ? colegio.codigoDane : null}
                iniciales={iniciales}
                marcaUrl={marcaUrl}
              />

              <LoginStepBar actual={paso} />

              {paso === 1 ? (
                <section aria-labelledby="paso1-titulo">
                  <h2 id="paso1-titulo" className="m3-headline-small step-titulo">
                    Iniciar sesión
                  </h2>

                  {colegioNoDisponible !== null ? (
                    <ErrorBanner
                      tono="aviso"
                      icono="block"
                      titulo="Colegio no disponible"
                      mensaje={
                        colegioNoDisponible === EstadoColegio.PENDIENTE_ELIMINACION
                          ? 'El colegio está en proceso de eliminación. Contacta a soporte.'
                          : 'El acceso está suspendido. Contacta a soporte.'
                      }
                    />
                  ) : null}

                  <form onSubmit={onEnviarPaso1} className="login-form" noValidate>
                    <TextField
                      id="usuario"
                      label="Nombre de usuario"
                      value={usuario}
                      onChange={(v) => {
                        setUsuario(v);
                        limpiarAviso('usuario');
                        // El aviso de colegio no disponible es del usuario
                        // anterior: al corregirlo se retira junto con su marca.
                        if (colegioNoDisponible !== null) {
                          setColegioNoDisponible(null);
                          setColegio(null);
                          limpiarPaleta();
                        }
                      }}
                      autoComplete="username"
                      maxLength={64}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      ayuda="Ejemplo: maria@sanjose"
                      error={avisos.usuario}
                      autoFocus
                    />
                    <M3Button
                      type="submit"
                      grande
                      icono="arrow_forward"
                      iconoAlFinal
                      className="full-width login-submit"
                      disabled={identificando}
                    >
                      {identificando ? 'Buscando tu colegio…' : 'Continuar'}
                    </M3Button>
                  </form>
                </section>
              ) : (
                <section aria-labelledby="paso2-titulo">
                  <h2 id="paso2-titulo" className="visually-hidden">
                    Contraseña
                  </h2>
                  <M3Button
                    variante="text"
                    className="btn-volver"
                    onClick={volverAlInicio}
                    icono="arrow_back"
                    type="button"
                    disabled={enviando}
                  >
                    Cambiar usuario
                  </M3Button>
                  <p className="m3-body-medium step-subtitulo">
                    Entrando como <strong className="strong-on-surface">{usuario.trim()}</strong>
                  </p>

                  <form onSubmit={onEnviarPaso2} className="login-form" noValidate>
                    {/*
                     * Campo de usuario para los gestores de contraseñas: el
                     * correo se capturó en el paso 1, pero Chrome/Dashlane
                     * exigen un campo de usuario EN EL MISMO formulario que la
                     * contraseña para poder asociarla. Va oculto y es de solo
                     * lectura (el valor lo controla el paso 1).
                     */}
                    <input
                      type="text"
                      name="username"
                      autoComplete="username"
                      value={usuario.trim().toLowerCase()}
                      readOnly
                      hidden
                      tabIndex={-1}
                      aria-hidden="true"
                    />
                    <TextField
                      id="password"
                      label="Contraseña"
                      tipo={mostrarPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(v) => {
                        setPassword(v);
                        limpiarAviso('contrasena');
                      }}
                      autoComplete="current-password"
                      maxLength={32}
                      error={avisos.contrasena}
                      autoFocus
                      trailing={
                        <MostrarPassword
                          visible={mostrarPassword}
                          onToggle={() => setMostrarPassword((v) => !v)}
                        />
                      }
                    />

                    {!esPlataforma ? (
                      <div className="fila-recordar">
                        <label className="m3-checkbox-label">
                          <input
                            type="checkbox"
                            checked={recordarme}
                            onChange={(e) => setRecordarme(e.target.checked)}
                            className="visually-hidden"
                          />
                          <span className="m3-checkbox-box" aria-hidden="true">
                            <span className="material-symbols-outlined">check</span>
                          </span>
                          <span className="m3-body-medium">Mantener sesión</span>
                        </label>
                        <M3Button
                          variante="text"
                          type="button"
                          className="btn-olvide"
                          aria-haspopup="dialog"
                          onClick={() => {
                            setToast(null);
                            setRecuperacionAbierta(true);
                          }}
                        >
                          ¿Olvidaste tu contraseña?
                        </M3Button>
                      </div>
                    ) : null}

                    <M3Button
                      type="submit"
                      grande
                      className="full-width login-submit"
                      disabled={enviando}
                    >
                      {enviando ? 'Ingresando…' : 'Ingresar'}
                    </M3Button>
                  </form>
                </section>
              )}
            </>
          )}

          {!bloqueada && paso === 1 ? (
            <footer className="login-footer">
              <button
                type="button"
                className="login-footer-link"
                aria-haspopup="dialog"
                onClick={() => {
                  setToast(null);
                  setVerificacionAbierta(true);
                }}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  verified
                </span>
                Verificar un certificado
              </button>
            </footer>
          ) : null}
        </div>
      </main>
      {verificacionAbierta ? <VerificarCertificadoModal onCerrar={cerrarVerificacion} /> : null}
      {recuperacionAbierta ? (
        <RecuperarPasswordModal
          usuario={usuario.trim().toLowerCase()}
          onCerrar={cerrarRecuperacion}
        />
      ) : null}
      {toast !== null ? (
        <Toast mensaje={toast} tono="error" duracion={6000} onCerrar={() => setToast(null)} />
      ) : null}
    </>
  );
}
