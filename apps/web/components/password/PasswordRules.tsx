/**
 * Chips de requisitos de contraseña. Una sola copia para las pantallas que
 * crean o cambian la clave: cambio forzado, recuperación por enlace y
 * plataforma.
 */
import { REQUISITOS_PASSWORD } from '@eduplatform/types';

interface PasswordRulesProps {
  id: string;
  password: string;
  etiqueta?: string;
}

export function PasswordRules({
  id,
  password,
  etiqueta = 'Requisitos de la contraseña',
}: PasswordRulesProps) {
  return (
    <div id={id} className="reglas-lista" role="list" aria-live="polite" aria-label={etiqueta}>
      {REQUISITOS_PASSWORD.map((regla) => {
        const cumplida = regla.cumple(password);
        return (
          <span
            key={regla.id}
            role="listitem"
            className={`m3-body-small regla${cumplida ? ' cumplida' : ''}`}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              {cumplida ? 'check_circle' : 'circle'}
            </span>
            {regla.texto}
            <span className="visually-hidden">{cumplida ? ' cumplido' : ' pendiente'}</span>
          </span>
        );
      })}
    </div>
  );
}
