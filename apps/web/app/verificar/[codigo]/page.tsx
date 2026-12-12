'use client';

/** Verificación pública de certificados: solo confirma el código. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CertificadoVerificacionDatos } from '@/components/CertificadoVerificacionDatos';
import { ApiError } from '@/lib/api';
import { verificarCertificado } from '@/lib/academico';
import {
  CODIGO_VERIFICACION_LARGO,
  esCodigoVerificacionValido,
  type CertificadoVerificacion,
} from '@eduplatform/types';

export default function VerificarPage() {
  const params = useParams<{ codigo: string }>();
  const codigo = typeof params.codigo === 'string' ? params.codigo : '';
  const [datos, setDatos] = useState<CertificadoVerificacion | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    setCargando(true);
    setFallo(null);
    setDatos(null);
    // Un código truncado o con espacios no llega a la red: antes producía un
    // 404 en la consola y la API ni se enteraba de la errata.
    if (!esCodigoVerificacionValido(codigo)) {
      setFallo(`Revisa el código: debe tener ${CODIGO_VERIFICACION_LARGO} caracteres.`);
      setCargando(false);
      return;
    }
    let vigente = true;
    verificarCertificado(codigo)
      .then((respuesta) => {
        if (vigente) setDatos(respuesta);
      })
      .catch((err: unknown) => {
        if (!vigente) return;
        // Solo un 404 significa que el certificado no existe. Un fallo de red,
        // un 429 o un 5xx no pueden pintarse como «no encontramos el código»:
        // el usuario acabaría corrigiendo un código que sí era correcto.
        if (err instanceof ApiError && err.status === 404) {
          setFallo('Código no encontrado.');
        } else if (err instanceof Error && err.message.trim() !== '') {
          setFallo(err.message);
        } else {
          setFallo('No pudimos verificar el código. Intenta de nuevo.');
        }
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => {
      vigente = false;
    };
  }, [codigo]);

  return (
    <main className="verificar-pagina">
      <article className="dash-card verificar-tarjeta">
        <p className="dash-eyebrow">EduPlatform · Verificación</p>
        <h1>Certificado</h1>
        {cargando ? <p className="dash-detalle">Consultando el código…</p> : null}
        {fallo !== null ? (
          <p className="verificar-estado verificar-estado--error">
            <span className="material-symbols-outlined" aria-hidden="true">
              error
            </span>
            {fallo}
          </p>
        ) : null}
        {datos !== null ? (
          <>
            <p
              className={`verificar-estado verificar-estado--${datos.valido ? 'ok' : 'error'}`}
              role="status"
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {datos.valido ? 'verified' : 'block'}
              </span>
              {datos.valido ? 'Certificado válido' : 'Certificado anulado'}
            </p>
            {datos.fechaAnulacion !== null ? (
              <p className="dash-detalle">
                Anulado el {new Date(datos.fechaAnulacion).toLocaleString('es-CO')} — ya no es
                válido.
              </p>
            ) : null}
            <CertificadoVerificacionDatos datos={datos} />
          </>
        ) : null}
        <Link className="mod-enlace" href="/login">
          Volver al inicio
        </Link>
      </article>
    </main>
  );
}
