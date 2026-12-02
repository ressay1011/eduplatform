import type { RefObject } from 'react';

interface LoginModalExitoProps {
  icono: string;
  titulo: string;
  texto?: string | undefined;
  nota?: string | undefined;
  panelRef?: RefObject<HTMLDivElement | null>;
  /** El panel verde es el de éxito; el rojo se usa para un resultado negativo. */
  tono?: 'exito' | 'error';
}

/** Panel de resultado común de los modales públicos del login. */
export function LoginModalExito({
  icono,
  titulo,
  texto,
  nota,
  panelRef,
  tono = 'exito',
}: LoginModalExitoProps) {
  return (
    <div
      ref={panelRef}
      className={`login-modal-exito-panel${tono === 'error' ? ' login-modal-exito-panel--error' : ''}`}
      role="status"
      tabIndex={-1}
    >
      <span className="login-modal-exito-icon material-symbols-outlined" aria-hidden="true">
        {icono}
      </span>
      <div className="login-modal-exito-copy">
        <p className="login-modal-exito-titulo">{titulo}</p>
        {texto !== undefined ? <p className="login-modal-exito-texto">{texto}</p> : null}
        {nota !== undefined ? <p className="login-modal-exito-nota">{nota}</p> : null}
      </div>
    </div>
  );
}
