'use client';

/**
 * /dashboard/perfil — la cuenta del admin es estable.
 *
 * La persona que administra el colegio cambia solo la parte local de su
 * usuario (el código del colegio es inmutable), sus nombres/apellidos y su
 * contraseña. Ninguno de estos cambios crea una cuenta nueva ni toca el rol.
 */
import { useEffect, useState, type SyntheticEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { MostrarPassword } from '@/components/MostrarPassword';
import { TextField } from '@/components/TextField';
import { SESION_KEY, useSesion } from '@/hooks/useSesion';
import { useActualizarUsuario, useUsuario } from '@/hooks/useUsuarios';
import { ApiError, cambiarPassword } from '@/lib/api';

/** Separa `persona@codigo` sin asumir que la parte local sea siempre `admin`. */
function partesDeUsuario(usuario: string): { local: string; codigo: string } {
  const indice = usuario.lastIndexOf('@');
  if (indice <= 0) return { local: usuario, codigo: '' };
  return { local: usuario.slice(0, indice), codigo: usuario.slice(indice + 1) };
}

export default function PerfilPage() {
  const queryClient = useQueryClient();
  const { data: sesion } = useSesion();
  const usuarioId = sesion?.tipo === 'colegio' ? sesion.usuario.id : '';
  const { data: usuario, isLoading, isError, error } = useUsuario(usuarioId);
  const actualizar = useActualizarUsuario(usuarioId);

  const [inicializado, setInicializado] = useState(false);
  const [nombres, setNombres] = useState('');
  const [apellidos, setApellidos] = useState('');
  const [local, setLocal] = useState('');
  const [emailContacto, setEmailContacto] = useState('');
  const [codigo, setCodigo] = useState('');
  const [usuarioBase, setUsuarioBase] = useState('');
  const [passwordUsuario, setPasswordUsuario] = useState('');
  const [verPasswordUsuario, setVerPasswordUsuario] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const [passwordActual, setPasswordActual] = useState('');
  const [passwordNueva, setPasswordNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [verActual, setVerActual] = useState(false);
  const [verNueva, setVerNueva] = useState(false);
  const [verConfirmar, setVerConfirmar] = useState(false);
  const [mensajePassword, setMensajePassword] = useState<string | null>(null);
  const [errorPassword, setErrorPassword] = useState<string | null>(null);
  const [guardandoPassword, setGuardandoPassword] = useState(false);

  useEffect(() => {
    if (usuario === undefined || inicializado) return;
    const partes = partesDeUsuario(usuario.usuario);
    setNombres(usuario.nombres);
    setApellidos(usuario.apellidos);
    setLocal(partes.local);
    setEmailContacto(usuario.emailContacto ?? '');
    setCodigo(partes.codigo);
    setUsuarioBase(usuario.usuario);
    setInicializado(true);
  }, [usuario, inicializado]);

  if (sesion === undefined || isLoading) {
    return (
      <DashboardShell seccion="perfil" breadcrumb="Colegio · Mi perfil">
        <p className="m3-body-medium">Cargando tu perfil…</p>
      </DashboardShell>
    );
  }

  if (sesion.tipo !== 'colegio') {
    return (
      <DashboardShell seccion="perfil" breadcrumb="Colegio · Mi perfil">
        <ErrorBanner
          tono="aviso"
          icono="lock"
          titulo="Perfil no disponible"
          mensaje="Esta página es para usuarios de un colegio."
        />
      </DashboardShell>
    );
  }

  if (isError || usuario === undefined) {
    return (
      <DashboardShell seccion="perfil" breadcrumb="Colegio · Mi perfil">
        <ErrorBanner
          titulo="No pudimos cargar tu perfil"
          mensaje={error instanceof Error ? error.message : 'Intenta de nuevo.'}
        />
      </DashboardShell>
    );
  }

  const esAdmin = sesion.esAdmin;
  const usuarioAnterior = `${local}@${codigo}`;
  const cambioUsuario = usuarioAnterior !== usuarioBase;

  const guardarPerfil = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setMensaje(null);
    setErrorForm(null);

    if (cambioUsuario && local.trim() === '') {
      setErrorForm('Escribe la parte local de tu usuario.');
      return;
    }
    if (esAdmin && emailContacto.trim() === '') {
      setErrorForm('Escribe tu correo de contacto para recuperar el acceso.');
      return;
    }
    if (cambioUsuario && passwordUsuario.trim() === '') {
      setErrorForm('Escribe tu contraseña actual para cambiar el nombre de usuario.');
      return;
    }
    const dto: {
      nombres?: string;
      apellidos?: string;
      usuario?: string;
      emailContacto?: string | null;
      passwordActual?: string;
    } = {};
    if (nombres !== usuario.nombres) dto.nombres = nombres;
    if (apellidos !== usuario.apellidos) dto.apellidos = apellidos;
    const emailFinal = emailContacto.trim() === '' ? null : emailContacto.trim();
    if (emailFinal !== usuario.emailContacto) dto.emailContacto = emailFinal;
    if (cambioUsuario) {
      dto.usuario = local;
      dto.passwordActual = passwordUsuario;
    }
    if (Object.keys(dto).length === 0) {
      setMensaje('No hay cambios para guardar.');
      return;
    }
    try {
      const actualizado = await actualizar.mutateAsync(dto);
      setUsuarioBase(actualizado.usuario);
      setEmailContacto(actualizado.emailContacto ?? '');
      const partes = partesDeUsuario(actualizado.usuario);
      setLocal(partes.local);
      setCodigo(partes.codigo);
      await queryClient.invalidateQueries({ queryKey: SESION_KEY });
      await queryClient.invalidateQueries({ queryKey: ['usuarios', 'detalle', usuarioId] });
      setPasswordUsuario('');
      setMensaje('Perfil actualizado.');
    } catch (err) {
      setErrorForm(err instanceof ApiError ? err.message : 'No se pudo guardar el perfil.');
    }
  };

  const guardarPassword = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setMensajePassword(null);
    setErrorPassword(null);
    if (passwordActual.trim() === '') {
      setErrorPassword('Escribe tu contraseña actual.');
      return;
    }
    if (passwordNueva !== confirmar) {
      setErrorPassword('Las contraseñas no coinciden.');
      return;
    }
    setGuardandoPassword(true);
    try {
      await cambiarPassword({ passwordActual, passwordNueva });
      setPasswordActual('');
      setPasswordNueva('');
      setConfirmar('');
      setMensajePassword('Contraseña actualizada. Las demás sesiones fueron cerradas.');
    } catch (err) {
      setErrorPassword(err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setGuardandoPassword(false);
    }
  };

  return (
    <DashboardShell seccion="perfil" breadcrumb="Colegio · Mi perfil">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Cuenta</p>
        <h1>Mi perfil</h1>
        <p>
          La cuenta del colegio es permanente. Cambia la parte local de tu usuario, tus datos o tu
          contraseña sin crear una cuenta nueva.
        </p>
      </section>

      {mensaje !== null ? (
        <p className="aviso-guardado" role="status">
          {mensaje}
        </p>
      ) : null}
      {errorForm !== null ? <ErrorBanner titulo="No se pudo guardar" mensaje={errorForm} /> : null}

      <article className="dash-card">
        <h2 className="m3-title-medium">Datos de la cuenta</h2>
        {!esAdmin ? (
          <p className="dash-detalle">
            Solo el administrador del colegio puede cambiar esta cuenta.
          </p>
        ) : (
          <form onSubmit={(e) => void guardarPerfil(e)} className="login-form" noValidate>
            <div className="form-grid">
              <TextField
                id="perfil-nombres"
                label="Nombres (opcional)"
                tipo="text"
                value={nombres}
                onChange={setNombres}
                autoComplete="given-name"
              />
              <TextField
                id="perfil-apellidos"
                label="Apellidos (opcional)"
                tipo="text"
                value={apellidos}
                onChange={setApellidos}
                autoComplete="family-name"
              />
            </div>

            <TextField
              id="perfil-email"
              label="Correo de contacto"
              tipo="email"
              value={emailContacto}
              onChange={setEmailContacto}
              autoComplete="email"
              ayuda="Aquí llegan los enlaces mágicos de recuperación."
            />

            <div>
              <label className="m3-select-label" htmlFor="perfil-usuario">
                Nombre de usuario
              </label>
              <div className="perfil-usuario-fijo">
                <input
                  id="perfil-usuario"
                  value={local}
                  onChange={(e) => setLocal(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby="perfil-usuario-ayuda"
                />
                <span aria-hidden="true">@{codigo}</span>
              </div>
              <p id="perfil-usuario-ayuda" className="m3-body-small">
                Solo cambia la parte anterior a la @. El código <strong>@{codigo}</strong> es el
                código del colegio y no se modifica.
              </p>
            </div>

            {cambioUsuario ? (
              <TextField
                id="perfil-password-usuario"
                label="Contraseña actual para confirmar el cambio"
                tipo={verPasswordUsuario ? 'text' : 'password'}
                value={passwordUsuario}
                onChange={(v) => {
                  setPasswordUsuario(v);
                  setErrorForm(null);
                }}
                autoComplete="current-password"
                maxLength={32}
                trailing={
                  <MostrarPassword
                    visible={verPasswordUsuario}
                    onToggle={() => setVerPasswordUsuario((v) => !v)}
                  />
                }
              />
            ) : null}

            <div className="acciones-fila">
              <M3Button type="submit" grande disabled={actualizar.isPending} icono="save">
                {actualizar.isPending ? 'Guardando…' : 'Guardar datos'}
              </M3Button>
            </div>
          </form>
        )}
      </article>

      {mensajePassword !== null ? (
        <p className="aviso-guardado" role="status">
          {mensajePassword}
        </p>
      ) : null}
      {errorPassword !== null ? (
        <ErrorBanner titulo="No se pudo cambiar la contraseña" mensaje={errorPassword} />
      ) : null}

      <article className="dash-card">
        <h2 className="m3-title-medium">Cambiar contraseña</h2>
        <p className="dash-detalle">Se exige la contraseña actual para confirmar el cambio.</p>
        <form onSubmit={(e) => void guardarPassword(e)} className="login-form" noValidate>
          <TextField
            id="perfil-password-actual"
            label="Contraseña actual"
            tipo={verActual ? 'text' : 'password'}
            value={passwordActual}
            onChange={(v) => {
              setPasswordActual(v);
              setErrorPassword(null);
            }}
            autoComplete="current-password"
            maxLength={32}
            trailing={
              <MostrarPassword visible={verActual} onToggle={() => setVerActual((v) => !v)} />
            }
          />
          <TextField
            id="perfil-password-nueva"
            label="Nueva contraseña"
            tipo={verNueva ? 'text' : 'password'}
            value={passwordNueva}
            onChange={(v) => {
              setPasswordNueva(v);
              setErrorPassword(null);
            }}
            autoComplete="new-password"
            maxLength={32}
            trailing={
              <MostrarPassword visible={verNueva} onToggle={() => setVerNueva((v) => !v)} />
            }
          />
          <TextField
            id="perfil-password-confirmar"
            label="Confirmar nueva contraseña"
            tipo={verConfirmar ? 'text' : 'password'}
            value={confirmar}
            onChange={(v) => {
              setConfirmar(v);
              setErrorPassword(null);
            }}
            autoComplete="new-password"
            maxLength={32}
            trailing={
              <MostrarPassword
                visible={verConfirmar}
                onToggle={() => setVerConfirmar((v) => !v)}
                etiqueta="confirmación de contraseña"
              />
            }
          />
          <div className="acciones-fila">
            <M3Button type="submit" grande disabled={guardandoPassword} icono="lock">
              {guardandoPassword ? 'Guardando…' : 'Cambiar contraseña'}
            </M3Button>
          </div>
        </form>
      </article>
    </DashboardShell>
  );
}
