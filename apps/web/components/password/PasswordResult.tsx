/**
 * Resultado de un flujo de contraseña (éxito, enlace inválido o error de
 * canje). Comparte la tarjeta de autenticación y los M3Button del resto de la
 * app; el icono va centrado y el bloque conserva el ancho de la tarjeta.
 */
import type { ReactNode } from 'react';

interface PasswordResultProps {
  tono: 'exito' | 'error' | 'neutro';
  icono: string;
  titulo: string;
  texto: string;
  children?: ReactNode;
}

export function PasswordResult({ tono, icono, titulo, texto, children }: PasswordResultProps) {
  return (
    <div
      className={`password-resultado password-resultado--${tono}`}
      role={tono === 'error' ? 'alert' : 'status'}
    >
      <span className="password-resultado-icono material-symbols-outlined" aria-hidden="true">
        {icono}
      </span>
      <h2 className="m3-headline-small password-resultado-titulo">{titulo}</h2>
      <p className="m3-body-medium password-resultado-texto">{texto}</p>
      {children}
    </div>
  );
}
