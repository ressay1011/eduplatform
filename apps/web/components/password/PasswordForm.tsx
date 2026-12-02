'use client';

/**
 * Formulario de contraseña compartido por el cambio forzado y la recuperación
 * por enlace. Cada página aporta el envío; aquí viven los campos, las reglas,
 * la validación y el aviso de error.
 */
import { useState, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { cumplePoliticaPassword } from '@eduplatform/types';
import { M3Button } from '@/components/M3Button';
import { MostrarPassword } from '@/components/MostrarPassword';
import { PasswordRules } from '@/components/password/PasswordRules';
import { TextField } from '@/components/TextField';
import { Toast } from '@/components/Toast';
import { ApiError } from '@/lib/api';

interface PasswordFormProps {
  idNueva: string;
  idConfirmar: string;
  idReglas: string;
  textoBoton: string;
  onGuardar: (passwordNueva: string) => Promise<void>;
  /** Se ejecuta antes de validar la política (p. ej. el token de recuperación). */
  validar?: (() => string | null) | undefined;
  /** Usuario de la cuenta para los gestores de contraseñas; va oculto. */
  usuarioCuenta?: string | undefined;
  iconoBoton?: string | undefined;
  /** Texto si el fallo no es de la API. */
  mensajeError?: string | undefined;
  anchoCompleto?: boolean | undefined;
}

export function PasswordForm({
  idNueva,
  idConfirmar,
  idReglas,
  textoBoton,
  onGuardar,
  validar,
  usuarioCuenta,
  iconoBoton,
  mensajeError = 'No se pudo guardar. Intenta de nuevo.',
  anchoCompleto = true,
}: PasswordFormProps) {
  const [passwordNueva, setPasswordNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [verNueva, setVerNueva] = useState(false);
  const [verConfirmar, setVerConfirmar] = useState(false);

  const onSubmit = async (e: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    const errorValidacion = validar?.() ?? null;
    if (errorValidacion !== null) {
      setError(errorValidacion);
      return;
    }
    if (!cumplePoliticaPassword(passwordNueva)) {
      setError('La contraseña no cumple la política de seguridad.');
      return;
    }
    if (passwordNueva !== confirmar) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setError(null);
    setBanner(null);
    setEnviando(true);
    try {
      await onGuardar(passwordNueva);
    } catch (err) {
      setBanner(err instanceof ApiError ? err.message : mensajeError);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      {banner !== null && typeof document !== 'undefined'
        ? createPortal(
            <Toast
              mensaje={banner}
              tono="error"
              duracion={6000}
              onCerrar={() => setBanner(null)}
            />,
            document.body,
          )
        : null}

      <form onSubmit={(e) => void onSubmit(e)} className="login-form" noValidate>
        {usuarioCuenta !== undefined && usuarioCuenta !== '' ? (
          <input
            id="username-cuenta"
            name="username"
            type="text"
            className="visually-hidden"
            value={usuarioCuenta}
            autoComplete="username"
            readOnly
            tabIndex={-1}
            aria-hidden="true"
          />
        ) : null}

        <div>
          <TextField
            id={idNueva}
            label="Nueva contraseña"
            tipo={verNueva ? 'text' : 'password'}
            value={passwordNueva}
            onChange={(v) => {
              setPasswordNueva(v);
              setError(null);
              setBanner(null);
            }}
            autoComplete="new-password"
            maxLength={32}
            autoFocus
            descritoPor={idReglas}
            trailing={
              <MostrarPassword visible={verNueva} onToggle={() => setVerNueva((v) => !v)} />
            }
          />
          <PasswordRules id={idReglas} password={passwordNueva} />
        </div>

        <TextField
          id={idConfirmar}
          label="Confirmar contraseña"
          tipo={verConfirmar ? 'text' : 'password'}
          value={confirmar}
          onChange={(v) => {
            setConfirmar(v);
            setError(null);
            setBanner(null);
          }}
          autoComplete="new-password"
          maxLength={32}
          error={error}
          trailing={
            <MostrarPassword
              visible={verConfirmar}
              onToggle={() => setVerConfirmar((v) => !v)}
              etiqueta="confirmación de contraseña"
            />
          }
        />

        <M3Button
          type="submit"
          grande
          {...(anchoCompleto ? { className: 'full-width' } : {})}
          {...(iconoBoton !== undefined ? { icono: iconoBoton } : {})}
          disabled={enviando}
        >
          {enviando ? 'Guardando…' : textoBoton}
        </M3Button>
      </form>
    </>
  );
}
