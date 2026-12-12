/** Chips de requisitos: una sola copia para cambio, recuperación y plataforma. */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { REQUISITOS_PASSWORD } from '@eduplatform/types';
import { PasswordRules } from '../password/PasswordRules';

describe('PasswordRules', () => {
  it('pinta una regla por requisito y las marca al cumplirse', () => {
    const { rerender } = render(<PasswordRules id="reglas-prueba" password="" />);

    expect(screen.getByRole('list', { name: 'Requisitos de la contraseña' })).toHaveAttribute(
      'id',
      'reglas-prueba',
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(REQUISITOS_PASSWORD.length);
    expect(screen.getByText('Mínimo 8 caracteres').closest('.regla')).not.toHaveClass('cumplida');
    expect(screen.getByText('Mínimo 8 caracteres').closest('.regla')).toHaveTextContent(
      'pendiente',
    );

    rerender(<PasswordRules id="reglas-prueba" password="Secreta1" />);

    const regla = screen.getByText('Mínimo 8 caracteres').closest('.regla');
    expect(regla).toHaveClass('cumplida');
    expect(regla).toHaveTextContent('cumplido');
    expect(regla?.querySelector('.material-symbols-outlined')).toHaveTextContent('check_circle');
  });
});
