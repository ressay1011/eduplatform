'use client';

/**
 * Modal informativo y solicitud al admin sin sacar al usuario del login.
 * La respuesta de la API es genérica: no se puede saber desde aquí si la
 * cuenta existe.
 */
import { useEffect, useRef, useState } from 'react';
import { LoginModal } from '@/components/login/LoginModal';
import { LoginModalExito } from '@/components/login/LoginModalExito';
import { M3Button } from '@/components/M3Button';
import { Toast } from '@/components/Toast';
import { ApiError, solicitarRecuperacion } from '@/lib/api';

interface RecuperarPasswordModalProps {
  usuario: string;
  onCerrar: () => void;
}

export function RecuperarPasswordModal({ usuario, onCerrar }: RecuperarPasswordModalProps) {
  const [enviando, setEnviando] = useState(false);
  const [enviada, setEnviada] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const panelExitoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (enviada) panelExitoRef.current?.focus();
  }, [enviada]);

  const solicitar = async (): Promise<void> => {
    setAviso(null);
    setEnviando(true);
    try {
      await solicitarRecuperacion(usuario);
      setEnviada(true);
    } catch (err) {
      // El 429 y los fallos de red ya traen un mensaje útil: no se tapa con
      // uno genérico o el usuario no sabe que debe esperar.
      setAviso(
        err instanceof ApiError ? err.message : 'No pudimos enviar la solicitud. Intenta de nuevo.',
      );
    } finally {
      setEnviando(false);
    }
  };

  return (
    <LoginModal
      titulo="Recuperar contraseña"
      icono="lock_reset"
      focoInicial="accion-principal"
      onCerrar={onCerrar}
    >
      {enviada ? (
        <div className="login-modal-resultado">
          <LoginModalExito
            panelRef={panelExitoRef}
            icono="check"
            titulo="Revisa tu correo"
            texto="Si la cuenta existe y tiene un correo registrado, te enviamos un enlace para crear una contraseña nueva."
            nota="Revisa también la carpeta de spam. El enlace vence en 30 minutos y solo se usa una vez."
          />
          <M3Button type="button" grande className="full-width" onClick={onCerrar}>
            Entendido
          </M3Button>
        </div>
      ) : (
        <>
          <div className="login-recuperacion">
            <p>
              Te enviaremos un enlace al correo de tu cuenta. Si no llega, contacta al administrador
              de tu colegio o de la plataforma.
            </p>
          </div>
          {aviso !== null ? (
            <Toast mensaje={aviso} tono="error" duracion={6000} onCerrar={() => setAviso(null)} />
          ) : null}
          <M3Button
            type="button"
            grande
            className="full-width"
            onClick={() => void solicitar()}
            disabled={enviando}
          >
            {enviando ? 'Enviando…' : 'Enviar enlace'}
          </M3Button>
        </>
      )}
    </LoginModal>
  );
}
