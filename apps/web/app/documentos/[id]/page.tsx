'use client';

/**
 * Vista imprimible de un certificado. No inyecta el HTML de la plantilla en el
 * DOM: lo muestra como texto de referencia y pinta un documento limpio con los
 * datos verificables. Así una plantilla editada no puede ejecutar scripts.
 */
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { getCertificadoDetalle } from '@/lib/academico';

export default function CertificadoPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const detalle = useQuery({
    queryKey: ['documentos', 'detalle', id],
    queryFn: () => getCertificadoDetalle(id),
    enabled: id !== '',
    retry: false,
  });

  return (
    <main className="verificar-pagina">
      <article className="dash-card verificar-tarjeta documento-imprimible">
        <p className="dash-eyebrow">EduPlatform · Documento</p>
        <h1>{detalle.data?.nombrePlantilla ?? 'Certificado'}</h1>
        {detalle.data?.estado === 'ANULADO' ? (
          <p className="verificar-estado verificar-estado--error" role="status">
            <span className="material-symbols-outlined" aria-hidden="true">
              block
            </span>
            Certificado anulado
          </p>
        ) : null}
        {detalle.isLoading ? <p className="dash-detalle">Cargando certificado…</p> : null}
        {detalle.error !== null ? (
          <ErrorBanner
            titulo="No se pudo cargar el certificado"
            mensaje={detalle.error instanceof Error ? detalle.error.message : 'Revisa la API.'}
          />
        ) : null}

        {detalle.data !== undefined ? (
          <>
            <dl className="verificar-datos">
              <div>
                <dt>Colegio</dt>
                <dd>{detalle.data.colegio}</dd>
              </div>
              <div>
                <dt>Estudiante</dt>
                <dd>{detalle.data.estudiante}</dd>
              </div>
              <div>
                <dt>Tipo</dt>
                <dd>{detalle.data.tipo}</dd>
              </div>
              <div>
                <dt>Fecha</dt>
                <dd>{new Date(detalle.data.fechaGeneracion).toLocaleDateString('es-CO')}</dd>
              </div>
              <div>
                <dt>Código</dt>
                <dd>{detalle.data.codigoVerificacion}</dd>
              </div>
              <div>
                <dt>Consecutivo</dt>
                <dd>{detalle.data.consecutivo}</dd>
              </div>
            </dl>
            <p className="dash-detalle">
              Verifica este documento en{' '}
              <a
                className="mod-enlace"
                href={`/verificar/${encodeURIComponent(detalle.data.codigoVerificacion)}`}
              >
                /verificar/{detalle.data.codigoVerificacion}
              </a>
              . La plantilla completa se conserva en el historial del colegio.
            </p>
            <details className="mod-form">
              <summary>HTML de la plantilla</summary>
              <pre className="documento-plantilla">{detalle.data.contenidoHtml}</pre>
            </details>
            <M3Button icono="print" onClick={() => window.print()}>
              Imprimir
            </M3Button>
          </>
        ) : null}
      </article>
    </main>
  );
}
