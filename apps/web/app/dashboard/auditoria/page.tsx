'use client';

/** Auditoría — últimos accesos y cambios sensibles del colegio. */
import { useQuery } from '@tanstack/react-query';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { getAuditoria } from '@/lib/academico';

function detalleCambios(
  cambios: Record<string, { antes: unknown; despues: unknown }> | null,
): string {
  if (cambios === null) return '';
  return Object.entries(cambios)
    .map(([campo, valor]) => {
      const antes = valor.antes === null || valor.antes === undefined ? '—' : String(valor.antes);
      const despues =
        valor.despues === null || valor.despues === undefined ? '—' : String(valor.despues);
      return `${campo}: ${antes} → ${despues}`;
    })
    .join(' · ');
}

export default function AuditoriaPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['panel', 'auditoria'],
    queryFn: getAuditoria,
    staleTime: 30_000,
  });

  return (
    <DashboardShell seccion="auditoria" breadcrumb="Colegio · Auditoría">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Trazabilidad</p>
        <h1>Auditoría</h1>
        <p>
          Acciones sensibles registradas para este colegio, de la más reciente a la más antigua.
        </p>
      </section>

      {error !== null ? (
        <ErrorBanner
          titulo="No se pudo cargar la auditoría"
          mensaje={error instanceof Error ? error.message : 'Revisa la API.'}
        />
      ) : null}

      <article className="dash-card">
        {isLoading ? <p className="dash-detalle">Cargando registros…</p> : null}
        {data !== undefined && data.length === 0 ? (
          <p className="dash-detalle">No hay movimientos registrados todavía.</p>
        ) : null}
        {data !== undefined && data.length > 0 ? (
          <div className="mod-tabla-envoltura">
            <table className="mod-tabla">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Acción</th>
                  <th>Entidad</th>
                  <th>Usuario</th>
                  <th>Motivo</th>
                </tr>
              </thead>
              <tbody>
                {data.map((fila) => (
                  <tr key={fila.id}>
                    <td>{new Date(fila.fecha).toLocaleString('es-CO')}</td>
                    <td>{fila.accion}</td>
                    <td>{fila.entidad}</td>
                    <td>{fila.usuario ?? 'Sistema'}</td>
                    <td>
                      <span>{fila.motivo ?? '—'}</span>
                      {fila.cambios !== null && Object.keys(fila.cambios).length > 0 ? (
                        <span className="m3-body-small" style={{ display: 'block' }}>
                          {detalleCambios(fila.cambios)}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </article>
    </DashboardShell>
  );
}
