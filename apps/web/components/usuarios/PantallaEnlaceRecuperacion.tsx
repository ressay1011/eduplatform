'use client';

/**
 * PantallaEnlaceRecuperacion — muestra el enlace mágico de un solo uso.
 *
 * No es una contraseña: si el correo se envió, la copia es un respaldo para
 * entregarlo por un canal seguro; si no, es la única forma de que llegue.
 */
import { useCallback, useState } from 'react';
import { M3Button } from '@/components/M3Button';

interface PantallaEnlaceRecuperacionProps {
  enlace: string;
  enviado: boolean;
  emailContacto: string | null;
  titulo: string;
  descripcion: string;
  textoBoton: string;
  onContinuar: () => void;
}

export function PantallaEnlaceRecuperacion({
  enlace,
  enviado,
  emailContacto,
  titulo,
  descripcion,
  textoBoton,
  onContinuar,
}: PantallaEnlaceRecuperacionProps) {
  const [copiado, setCopiado] = useState(false);

  const copiar = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(enlace);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  }, [enlace]);

  return (
    <section className="password-card" aria-labelledby="enlace-recuperacion-titulo">
      <div>
        <h2
          id="enlace-recuperacion-titulo"
          className="m3-title-medium"
          style={{ margin: '0 0 4px 0' }}
        >
          {titulo}
        </h2>
        <p
          className="m3-body-medium"
          style={{ margin: 0, color: 'var(--md-sys-color-on-surface-variant)' }}
        >
          {descripcion}
        </p>
        <p className="m3-body-small" style={{ margin: '8px 0 0' }}>
          {enviado && emailContacto !== null
            ? `Enviado a ${emailContacto}. También puedes copiarlo como respaldo.`
            : 'No se pudo enviar por correo. Copia el enlace y entrégalo por un canal seguro.'}
        </p>
      </div>

      <div
        className="password-valor"
        aria-label="Enlace de recuperación"
        onClick={() => void copiar()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') void copiar();
        }}
        style={{ overflowWrap: 'anywhere', fontSize: 14 }}
      >
        {enlace}
      </div>

      <div className="acciones-fila" style={{ marginTop: 0 }}>
        <M3Button
          variante="tonal"
          onClick={() => void copiar()}
          icono={copiado ? 'check' : 'content_copy'}
        >
          {copiado ? 'Copiado' : 'Copiar enlace'}
        </M3Button>
        <M3Button onClick={onContinuar} icono="arrow_forward" iconoAlFinal>
          {textoBoton}
        </M3Button>
      </div>

      <p
        className="m3-body-small"
        style={{ margin: 0, color: 'var(--md-sys-color-on-surface-variant)' }}
      >
        Vence en 30 minutos y se usa una sola vez. No es una contraseña temporal.
      </p>
    </section>
  );
}
