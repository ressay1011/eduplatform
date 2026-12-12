import type { ReactNode } from 'react';
import type { Metadata } from 'next';

/** La verificación es pública: no debe heredar el título del login. */
export const metadata: Metadata = {
  title: 'Verificar certificado — EduPlatform',
};

export default function VerificarLayout({ children }: { children: ReactNode }): ReactNode {
  return children;
}
