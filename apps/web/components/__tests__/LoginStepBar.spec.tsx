import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoginStepBar } from '@/components/login/LoginStepBar';

describe('LoginStepBar', () => {
  it('muestra el paso 1 como Usuario', () => {
    render(<LoginStepBar actual={1} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByText('Paso 1 de 2')).toBeInTheDocument();
    expect(screen.getByText('Usuario')).toBeInTheDocument();
  });

  it('muestra el paso 2 como Contraseña', () => {
    render(<LoginStepBar actual={2} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
    expect(screen.getByText('Paso 2 de 2')).toBeInTheDocument();
    expect(screen.getByText('Contraseña')).toBeInTheDocument();
  });
});
