/** Barra de pasos del login: reemplaza los dos puntos por una línea fina. */
interface LoginStepBarProps {
  actual: 1 | 2;
  total?: number;
}

export function LoginStepBar({ actual, total = 2 }: LoginStepBarProps) {
  const contexto = actual === 1 ? 'Usuario' : 'Contraseña';
  return (
    <div
      className="login-step"
      data-paso={actual}
      role="progressbar"
      aria-valuenow={actual}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-label={`Paso ${actual} de ${total}: ${contexto}`}
    >
      <div className="login-step-meta" aria-hidden="true">
        <strong>
          Paso {actual} de {total}
        </strong>
        <span>{contexto}</span>
      </div>
      <div className="login-step-track" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}
