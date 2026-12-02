'use client';

/**
 * Cambio de contraseña FORZADO (primer login) — la misma pantalla para un
 * usuario de colegio y para el SUPER_ADMIN. Consume POST /auth/cambiar-password
 * y entra al destino de su nivel (`/dashboard` o `/plataforma`). Sin sesión →
 * /login; sin flag de forzado → su destino.
 */
import { useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { CODIGO_PLATAFORMA } from '@eduplatform/types';
import '../estilos/autenticacion.css';
import { useQueryClient } from '@tanstack/react-query';
import { PaperBg } from '@/components/PaperBg';
import { PasswordForm } from '@/components/password/PasswordForm';
import { SESION_KEY, useSesion } from '@/hooks/useSesion';
import { ApiError, cambiarPassword } from '@/lib/api';
import { inicialesVisible, nombreVisible } from '@/lib/nombre';

export default function CambiarPasswordPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: sesion, isError } = useSesion();

  const esPlataforma = sesion?.tipo === 'plataforma';
  const debeCambiar =
    sesion === undefined
      ? undefined
      : sesion.tipo === 'colegio'
        ? sesion.usuario.debeCambiarPassword
        : sesion.plataformaUsuario.debeCambiarPassword;

  useEffect(() => {
    if (isError) {
      router.replace('/login');
      return;
    }
    if (debeCambiar === undefined) return;
    if (!debeCambiar) {
      router.replace(esPlataforma ? '/plataforma' : '/dashboard');
    }
  }, [debeCambiar, esPlataforma, isError, router]);

  const onGuardar = useCallback(
    async (passwordNueva: string): Promise<void> => {
      try {
        await cambiarPassword({ passwordNueva });
        // El flag debeCambiarPassword cambió: refrescar la sesión cacheada.
        await queryClient.invalidateQueries({ queryKey: SESION_KEY });
        router.replace(esPlataforma ? '/plataforma' : '/dashboard');
      } catch (err) {
        // En el primer login no hay contraseña actual que comparar; si la
        // sesión dejó de ser válida, el único destino es el login.
        if (err instanceof ApiError && err.status === 401 && err.code === 'UNAUTHORIZED') {
          router.replace('/login');
          return;
        }
        throw err;
      }
    },
    [esPlataforma, router, queryClient],
  );

  const sesionColegio = sesion !== undefined && sesion.tipo === 'colegio' ? sesion : null;
  const sesionPlataforma =
    sesion !== undefined && sesion.tipo === 'plataforma' ? sesion.plataformaUsuario : null;
  const persona =
    sesionColegio !== null
      ? sesionColegio.usuario
      : sesionPlataforma !== null
        ? { usuario: sesionPlataforma.usuario, nombres: sesionPlataforma.nombreCompleto }
        : null;

  /**
   * Usuario de la cuenta para el gestor de contraseñas: el formulario no lo
   * pide, pero el campo oculto ayuda a Chrome/Dashlane a asociar la contraseña
   * nueva con la cuenta. Se conserva; los `data-form-type` y el `action` nativo
   * que se probaron para Dashlane se retiraron.
   */
  const usuarioCuenta =
    sesionColegio !== null
      ? sesionColegio.usuario.usuario
      : sesionPlataforma !== null
        ? `${sesionPlataforma.usuario}@${CODIGO_PLATAFORMA}`
        : '';

  return (
    <>
      <PaperBg />
      <main className="stage" id="contenido-principal">
        <div className="stage-card cambiar-password-card fade">
          <h1 className="visually-hidden">Cambiar contraseña</h1>
          {persona === null ? (
            <p className="m3-body-medium">Verificando sesión…</p>
          ) : (
            <>
              <div className="dashboard-header">
                <div className="avatar-circle" aria-hidden="true">
                  {inicialesVisible(persona)}
                </div>
                <div>
                  <p className="m3-title-medium" style={{ margin: 0 }}>
                    {nombreVisible(persona)}
                  </p>
                  <p
                    className="m3-body-small"
                    style={{ color: 'var(--md-sys-color-on-surface-variant)', margin: 0 }}
                  >
                    {/* El colegio puede estar sin nombre (alta manual): se cae al genérico. */}
                    {sesionColegio !== null
                      ? sesionColegio.colegio.nombre.trim() === ''
                        ? 'EduPlatform'
                        : sesionColegio.colegio.nombre
                      : 'EduPlatform · Plataforma'}
                  </p>
                </div>
              </div>

              <div className="password-security-note" role="status">
                <span
                  className="password-security-note-icon material-symbols-outlined"
                  aria-hidden="true"
                >
                  verified_user
                </span>
                <div className="password-security-note-copy">
                  <p className="password-security-note-kicker">Seguridad de la cuenta</p>
                  <p className="password-security-note-titulo">Contraseña temporal</p>
                  <p className="password-security-note-texto">Crea una nueva para continuar.</p>
                </div>
              </div>

              <PasswordForm
                idNueva="password-nueva"
                idConfirmar="password-confirmar"
                idReglas="reglas-password"
                usuarioCuenta={usuarioCuenta}
                textoBoton="Guardar y continuar"
                onGuardar={onGuardar}
              />
            </>
          )}
        </div>
      </main>
    </>
  );
}
