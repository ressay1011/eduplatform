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
import { ErrorCodes, EstadoColegio, sufijoDeUsuario } from '@eduplatform/types';
import { BrandHeader } from '@/components/BrandHeader';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { MostrarPassword } from '@/components/MostrarPassword';
import { PaperBg } from '@/components/PaperBg';
import { StepDots } from '@/components/StepDots';
import { TextField } from '@/components/TextField';
import { SESION_KEY } from '@/hooks/useSesion';
import {
  ApiError,
  claveCodigo,
  getContextoColegio,
  iniciarSesion,
  type ContextoConSede,
} from '@/lib/api';
import { aplicarBranding, aplicarPaleta, guardarPaleta } from '@/lib/branding';
import { inicialesDe } from '@/lib/iniciales';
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

/** Mensajes visibles, por campo. Antes eran tres `useState` sueltos y un booleano. */
interface AvisosLogin {
  /** Error bajo el campo de usuario (paso 1). */
  usuario: string | null;
  /** Error bajo el campo de contraseña (paso 2). */
  contrasena: string | null;
  /** Error general, sobre el formulario. */
  banner: string | null;
  /** Nota informativa de recuperación: no es un error. */
  recuperacion: boolean;
}

const AVISOS_VACIOS: AvisosLogin = {
  usuario: null,
  contrasena: null,
  banner: null,
  recuperacion: false,
};

export function LoginFlow() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [colegio, setColegio] = useState<ContextoConSede | null>(null);
  const [recordarme, setRecordarme] = useState(false);
  const [mostrarPassword, setMostrarPassword] = useState(false);

  /**
   * Una sola fase y un solo objeto de avisos. Antes eran siete `useState`
   * (`identificando`, `enviando`, `bloqueada` y cuatro mensajes) que permitían
   * combinaciones imposibles —«bloqueada» y «enviando» a la vez— y obligaban a
   * recordar cuál limpiar en cada rama. El paso se deduce de la fase.
   */
  const [fase, setFase] = useState<FaseLogin>('usuario');
  const [avisos, setAvisos] = useState<AvisosLogin>(AVISOS_VACIOS);

  const paso: 1 | 2 = fase === 'usuario' || fase === 'identificando' ? 1 : 2;
  const bloqueada = fase === 'bloqueada';
  const identificando = fase === 'identificando';
  const enviando = fase === 'enviando';

  /** Limpia el mensaje de un campo sin tocar los demás. */
  function limpiarAviso(campo: 'usuario' | 'contrasena'): void {
    setAvisos((actual) => (actual[campo] === null ? actual : { ...actual, [campo]: null }));
  }

  // Foco inicial en el correo: el login es de una sola entrada, así que el
  // usuario puede empezar a escribir sin hacer clic (y los lectores de
  // pantalla anuncian el campo). `autoFocus` de React no siempre se aplica
  // tras la hidratación; el efecto es determinista.
  useEffect(() => {
    document.getElementById('usuario')?.focus();
  }, []);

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
        setAvisos((actual) => ({ ...actual, usuario: 'Usuario inválido.' }));
        return;
      }

      setAvisos((actual) => ({ ...actual, usuario: null, banner: null }));

      // El colegio sale del propio usuario:
      // `admin@juanaArias` → colegio `juanaArias`.
      const sufijo = sufijoDeUsuario(valor);
      if (sufijo === null) {
        setAvisos((actual) => ({
          ...actual,
          usuario: 'Escribe tu usuario con el colegio: por ejemplo usuario@Codigo.',
        }));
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
        setFase('password');
      } catch (err) {
        setFase('usuario');
        if (err instanceof ApiError && err.status === 404) {
          setAvisos((actual) => ({
            ...actual,
            usuario: 'No encontramos ningún colegio para ese usuario.',
          }));
        } else if (err instanceof ApiError) {
          setAvisos((actual) => ({ ...actual, banner: err.message }));
        } else {
          setAvisos((actual) => ({
            ...actual,
            banner: 'No pudimos verificar tu colegio. Intenta de nuevo.',
          }));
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
      setAvisos((actual) => ({ ...actual, banner: null, recuperacion: false }));
      try {
        const respuesta = await iniciarSesion({
          usuario: usuario.trim(),
          password,
          rememberMe: recordarme,
        });
        // La sesión anterior no puede sobrevivir a la navegación: se tira la
        // caché (sincrónico) y el panel la vuelve a pedir al montar. Antes se
        // esperaba a `/me` aquí, con el botón en «Ingresando…» ~200 ms de más, y
        // un `invalidateQueries` sin espera dejaría pintar la sesión cacheada
        // del usuario anterior mientras llega la nueva.
        queryClient.removeQueries({ queryKey: SESION_KEY });
        router.push(respuesta.usuario.debeCambiarPassword ? '/cambiar-password' : '/dashboard');
      } catch (err) {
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
          setAvisos((actual) => ({ ...actual, banner: err.message }));
        } else {
          setAvisos((actual) => ({
            ...actual,
            banner: 'Ocurrió un error inesperado. Intenta de nuevo.',
          }));
        }
      }
    },
    [password, usuario, recordarme, router, queryClient],
  );

  // Un colegio recién entregado aún no tiene nombre: hasta que lo tenga, el
  // login se presenta como EduPlatform para no dejar la cabecera vacía.
  const nombreColegio = colegio?.nombre.trim() ?? '';
  const nombreVisible = nombreColegio === '' ? 'EduPlatform' : nombreColegio;
  const iniciales = nombreColegio === '' ? 'EP' : inicialesDe(nombreColegio);
  /**
   * Mientras no haya colegio con nombre, la cabecera es la de la plataforma y
   * lleva su icono en lugar de las iniciales «EP»; con colegio, las iniciales
   * (los logos de colegio aún no se suben desde la app).
   */
  const marcaUrl = nombreColegio === '' ? '/icon.svg' : null;

  return (
    <>
      <PaperBg />
      <main className="stage" id="contenido-principal">
        <div className="stage-card fade">
          {bloqueada ? (
            <section aria-labelledby="bloqueada-titulo" className="locked-card">
              <div className="locked-icon" aria-hidden="true">
                <span className="material-symbols-outlined">lock</span>
              </div>
              <h2 id="bloqueada-titulo" className="m3-headline-small locked-titulo">
                Cuenta bloqueada
              </h2>
              <p className="m3-body-medium locked-bajada">
                Por seguridad, bloqueamos esta cuenta tras varios intentos fallidos.
              </p>
              <div className="locked-info">
                <p className="m3-body-medium locked-nota">
                  El bloqueo se levanta automáticamente en <strong>15 minutos</strong> o contactando
                  al admin de tu colegio.
                </p>
              </div>
              <M3Button
                grande
                className="full-width"
                onClick={() => {
                  setFase('password');
                  setAvisos(AVISOS_VACIOS);
                }}
              >
                Volver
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

              <StepDots total={2} actual={paso} />

              {paso === 1 ? (
                <section aria-labelledby="paso1-titulo">
                  <h2 id="paso1-titulo" className="m3-headline-small step-titulo">
                    Iniciar sesión
                  </h2>

                  {avisos.banner !== null ? (
                    <ErrorBanner titulo="No pudimos iniciar sesión" mensaje={avisos.banner} />
                  ) : null}

                  <form onSubmit={onEnviarPaso1} className="login-form" noValidate>
                    <TextField
                      id="usuario"
                      label="Nombre de usuario"
                      value={usuario}
                      onChange={(v) => {
                        setUsuario(v);
                        limpiarAviso('usuario');
                      }}
                      autoComplete="username"
                      ayuda="Ejemplo: usuario@Codigo"
                      error={avisos.usuario}
                      autoFocus
                    />
                    <M3Button
                      type="submit"
                      grande
                      icono="arrow_forward"
                      iconoAlFinal
                      className="full-width"
                      disabled={identificando}
                    >
                      {identificando ? 'Buscando tu colegio…' : 'Continuar'}
                    </M3Button>
                  </form>
                </section>
              ) : (
                <section aria-labelledby="paso2-titulo">
                  <M3Button
                    variante="text"
                    className="btn-volver"
                    onClick={() => {
                      setFase('usuario');
                      setPassword('');
                      // Los avisos del paso 2 no deben quedar pegados al volver.
                      setAvisos(AVISOS_VACIOS);
                    }}
                    icono="arrow_back"
                    type="button"
                  >
                    Cambiar usuario
                  </M3Button>
                  <h2 id="paso2-titulo" className="m3-headline-small step-titulo">
                    Tu contraseña
                  </h2>
                  <p className="m3-body-medium step-subtitulo">
                    Estás entrando como{' '}
                    <strong className="strong-on-surface">{usuario.trim()}</strong>
                  </p>

                  {avisos.banner !== null ? (
                    <ErrorBanner titulo="No pudimos iniciar sesión" mensaje={avisos.banner} />
                  ) : null}

                  {avisos.recuperacion ? (
                    <ErrorBanner
                      tono="aviso"
                      icono="info"
                      titulo="Recuperar contraseña"
                      mensaje="Para restablecer tu contraseña, contacta al admin de tu colegio."
                    />
                  ) : null}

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
                      error={avisos.contrasena}
                      autoFocus
                      trailing={
                        <MostrarPassword
                          visible={mostrarPassword}
                          onToggle={() => setMostrarPassword((v) => !v)}
                        />
                      }
                    />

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
                        onClick={() => {
                          // Mientras no exista el envío de correos de recuperación,
                          // el camino es el admin del colegio (sin ruta de UI aún).
                          setAvisos((actual) => ({ ...actual, recuperacion: true }));
                        }}
                      >
                        ¿Olvidaste?
                      </M3Button>
                    </div>

                    <M3Button type="submit" grande className="full-width" disabled={enviando}>
                      {enviando ? 'Ingresando…' : 'Ingresar'}
                    </M3Button>
                  </form>
                </section>
              )}

              {colegio !== null && colegio.estado === EstadoColegio.SUSPENDIDO ? (
                <ErrorBanner
                  tono="aviso"
                  icono="block"
                  titulo="Colegio suspendido"
                  mensaje="El acceso está temporalmente suspendido. Contacta a soporte."
                />
              ) : null}
            </>
          )}
        </div>
      </main>
    </>
  );
}
