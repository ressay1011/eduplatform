'use client';

/**
 * /recuperar-password?token=... — canje público de un enlace mágico.
 *
 * No pide la contraseña anterior: el token de un solo uso es la credencial.
 * Al guardar, la API cambia la clave y revoca las demás sesiones; aquí solo se
 * muestra el resultado y se ofrece volver al login.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import '../estilos/autenticacion.css';
import { M3Button } from '@/components/M3Button';
import { PaperBg } from '@/components/PaperBg';
import { PasswordForm } from '@/components/password/PasswordForm';
import { PasswordResult } from '@/components/password/PasswordResult';
import { ApiError, restablecerConToken } from '@/lib/api';

export default function RecuperarPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [errorCanje, setErrorCanje] = useState<string | null>(null);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get('token') ?? '');
  }, []);

  const onGuardar = async (passwordNueva: string): Promise<void> => {
    if (token === null || token.trim() === '') return;
    setErrorCanje(null);
    try {
      await restablecerConToken({ token, passwordNueva });
      setListo(true);
    } catch (err) {
      setErrorCanje(err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña.');
    }
  };

  return (
    <>
      <PaperBg />
      <main className="stage" id="contenido-principal">
        <div className="stage-card cambiar-password-card fade">
          <h1 className="visually-hidden">Recuperar contraseña</h1>
          {listo ? (
            <PasswordResult
              tono="exito"
              icono="check"
              titulo="Contraseña actualizada"
              texto="Ya puedes entrar con tu nueva contraseña. Por seguridad cerramos tus sesiones anteriores."
            >
              <M3Button
                type="button"
                grande
                className="full-width"
                icono="login"
                onClick={() => router.replace('/login')}
              >
                Ir al login
              </M3Button>
            </PasswordResult>
          ) : errorCanje !== null ? (
            <PasswordResult
              tono="error"
              icono="priority_high"
              titulo="No se pudo cambiar la contraseña"
              texto={errorCanje}
            >
              <M3Button
                type="button"
                grande
                className="full-width"
                icono="login"
                onClick={() => router.replace('/login')}
              >
                Volver al login
              </M3Button>
            </PasswordResult>
          ) : token === null ? (
            <PasswordResult
              tono="neutro"
              icono="hourglass_top"
              titulo="Leyendo el enlace…"
              texto="Estamos validando tu enlace de recuperación."
            />
          ) : token.trim() === '' ? (
            <PasswordResult
              tono="error"
              icono="link_off"
              titulo="Enlace inválido"
              texto="Este enlace no es válido o ya expiró. Solicita uno nuevo desde el login."
            >
              <M3Button
                type="button"
                grande
                className="full-width"
                icono="login"
                onClick={() => router.replace('/login')}
              >
                Volver al login
              </M3Button>
            </PasswordResult>
          ) : (
            <>
              <div className="password-security-note" role="status">
                <span
                  className="password-security-note-icon material-symbols-outlined"
                  aria-hidden="true"
                >
                  lock_reset
                </span>
                <div className="password-security-note-copy">
                  <p className="password-security-note-kicker">Enlace de recuperación</p>
                  <p className="password-security-note-titulo">Crea una contraseña nueva</p>
                  <p className="password-security-note-texto">
                    El enlace vence en 30 minutos y solo se puede usar una vez.
                  </p>
                </div>
              </div>

              <PasswordForm
                idNueva="recuperar-password-nueva"
                idConfirmar="recuperar-password-confirmar"
                idReglas="reglas-password-recuperacion"
                textoBoton="Guardar contraseña"
                iconoBoton="lock_reset"
                onGuardar={onGuardar}
              />
            </>
          )}
        </div>
      </main>
    </>
  );
}
