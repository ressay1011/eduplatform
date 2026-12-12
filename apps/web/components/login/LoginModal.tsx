'use client';

/** Cáscara común de los modales públicos del login. */
import { useEffect, useId, useRef, type ReactNode } from 'react';

interface LoginModalProps {
  titulo: string;
  /** Opcional: los modales que no necesitan ceja no deben reservar su espacio. */
  eyebrow?: string;
  icono: string;
  onCerrar: () => void;
  children: ReactNode;
  descripcion?: string;
  /** Dónde dejar el foco al abrir; por defecto, el contenedor del diálogo. */
  focoInicial?: 'dialogo' | 'primer-campo' | 'accion-principal';
}

export function LoginModal({
  titulo,
  eyebrow,
  icono,
  onCerrar,
  children,
  descripcion,
  focoInicial = 'dialogo',
}: LoginModalProps) {
  const tituloId = useId();
  const descripcionId = useId();
  const dialogoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const anterior = document.activeElement;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const dialogo = dialogoRef.current;
    const campo =
      focoInicial === 'primer-campo'
        ? dialogo?.querySelector<HTMLElement>(
            'input:not([disabled]), textarea:not([disabled]), select:not([disabled])',
          )
        : null;
    const acciones =
      focoInicial === 'accion-principal'
        ? dialogo?.querySelectorAll<HTMLElement>('.m3-btn:not([disabled])')
        : null;
    const accionPrincipal = acciones?.[acciones.length - 1];
    const objetivo = campo ?? accionPrincipal ?? dialogo;
    objetivo?.focus();

    const alTeclear = (evento: KeyboardEvent): void => {
      if (evento.key === 'Escape') {
        onCerrar();
        return;
      }
      if (evento.key !== 'Tab') return;
      const enfocables = dialogoRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      );
      if (enfocables === undefined || enfocables.length === 0) return;
      const primero = enfocables[0];
      const ultimo = enfocables[enfocables.length - 1];
      if (primero === undefined || ultimo === undefined) return;
      if (document.activeElement === dialogoRef.current) {
        evento.preventDefault();
        (evento.shiftKey ? ultimo : primero).focus();
        return;
      }
      if (evento.shiftKey && document.activeElement === primero) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primero.focus();
      }
    };

    window.addEventListener('keydown', alTeclear);
    return () => {
      window.removeEventListener('keydown', alTeclear);
      document.body.style.overflow = overflowAnterior;
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, [focoInicial, onCerrar]);

  return (
    <div
      className="login-modal-scrim"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget) onCerrar();
      }}
    >
      <div
        ref={dialogoRef}
        className="login-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={descripcion === undefined ? undefined : descripcionId}
        tabIndex={-1}
      >
        <div className="login-modal-head">
          {eyebrow !== undefined ? <p className="login-modal-eyebrow">{eyebrow}</p> : null}
          <div className="login-modal-icon" aria-hidden="true">
            <span className="material-symbols-outlined">{icono}</span>
          </div>
          <div className="login-modal-copy">
            <h2 id={tituloId}>{titulo}</h2>
          </div>
          <button
            type="button"
            className="login-modal-close"
            onClick={onCerrar}
            aria-label="Cerrar"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {descripcion !== undefined ? (
          <p id={descripcionId} className="login-modal-descripcion">
            {descripcion}
          </p>
        ) : null}

        {children}
      </div>
    </div>
  );
}
