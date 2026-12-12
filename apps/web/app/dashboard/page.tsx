'use client';

/**
 * Inicio del panel. Los indicadores y accesos salen de `/api/panel`, que
 * arma el backend según el rol y los permisos de la sesión. No hay cifras
 * de maqueta: si el colegio no tiene datos, los conteos son cero.
 */
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { useSesion } from '@/hooks/useSesion';
import { nombreCorto } from '@/lib/nombre';
import { getAuditoria, getPanel } from '@/lib/academico';

function saludoDe(hora: number): string {
  if (hora < 12) return 'Buenos días';
  if (hora < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export default function DashboardPage() {
  const router = useRouter();
  const { data: sesion } = useSesion();
  const {
    data: panel,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['panel'],
    queryFn: getPanel,
    staleTime: 30_000,
  });
  const esAdmin = sesion?.tipo === 'colegio' && sesion.esAdmin;
  const { data: auditoria } = useQuery({
    queryKey: ['panel', 'auditoria'],
    queryFn: getAuditoria,
    enabled: esAdmin === true,
    staleTime: 60_000,
  });

  const soloPortal =
    sesion?.tipo === 'colegio' &&
    !sesion.esAdmin &&
    sesion.permisos.length > 0 &&
    sesion.permisos.every(
      (permiso) => permiso === 'portal.consultar' || permiso === 'horarios.ver',
    );

  useEffect(() => {
    if (soloPortal) router.replace('/portal');
  }, [router, soloPortal]);

  if (sesion === undefined || isLoading) {
    return (
      <div className="dash-page dash-cargando">
        <p className="m3-body-medium">Cargando tu colegio…</p>
      </div>
    );
  }

  if (error !== null || panel === undefined) {
    return (
      <div className="dash-page dash-cargando">
        <ErrorBanner
          titulo="No se pudo cargar el inicio"
          mensaje={error instanceof Error ? error.message : 'Revisa la API y vuelve a intentar.'}
        />
      </div>
    );
  }

  if (sesion.tipo === 'plataforma') {
    return (
      <div className="dash-page dash-cargando">
        <div className="dash-card">
          <h1 className="m3-headline-small">Hola, {sesion.plataformaUsuario.nombreCompleto}</h1>
          <p className="dash-detalle">Abre la consola de plataforma desde el menú superior.</p>
        </div>
      </div>
    );
  }

  const nombre = panel.nombre.trim() === '' ? nombreCorto(sesion.usuario) : panel.nombre;
  const periodo = panel.periodo;

  return (
    <DashboardShell seccion="inicio" breadcrumb={`${panel.colegioNombre} · Inicio`}>
      <section className="dash-saludo">
        <p className="dash-eyebrow">
          {panel.rol} · {periodo === null ? 'Sin período activo' : periodo.nombre}
        </p>
        <h1>
          {saludoDe(new Date().getHours())}, {nombre}
        </h1>
        <p>
          {periodo === null
            ? 'Configura el año lectivo para empezar a registrar el trabajo del colegio.'
            : `Período ${periodo.numero}: ${periodo.fechaInicio} a ${periodo.fechaFin}.`}
        </p>
      </section>

      {esAdmin === true ? <OnboardingChecklist /> : null}

      <section className="dash-kpis" aria-label="Indicadores del colegio">
        {panel.metricas.map((metrica) => (
          <article key={metrica.id} className={`dash-kpi dash-kpi--${metrica.tono}`}>
            <p className="dash-kpi-label">{metrica.etiqueta}</p>
            <p className="dash-kpi-valor">{metrica.valor}</p>
            <p className="dash-kpi-pie">{metrica.detalle ?? 'Sin detalle'}</p>
          </article>
        ))}
      </section>

      <div className="dash-grid">
        <section className="dash-col">
          <article className="dash-card">
            <div className="dash-fila-titulo">
              <h2>Accesos del rol</h2>
              <span className="dash-chip">{panel.rol}</span>
            </div>
            <div className="dash-accesos">
              {panel.modulos
                .filter((modulo) => modulo.id !== 'portal' || soloPortal)
                .map((modulo) => (
                  <button
                    key={modulo.id}
                    type="button"
                    className="dash-acceso"
                    onClick={() => router.push(modulo.ruta)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {modulo.icono}
                    </span>
                    <span className="dash-acceso-texto">
                      <strong>{modulo.titulo}</strong>
                      <span>{modulo.descripcion}</span>
                    </span>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                ))}
            </div>
          </article>

          <article className="dash-card">
            <h2>Alertas</h2>
            {panel.alertas.length === 0 ? (
              <p className="dash-detalle">Todo al día. No hay alertas para tu rol.</p>
            ) : (
              <div className="dash-lista">
                {panel.alertas.map((alerta) => (
                  <button
                    key={alerta.id}
                    type="button"
                    className={`dash-alerta dash-alerta--${alerta.tipo}`}
                    onClick={() => {
                      if (alerta.ruta !== null) router.push(alerta.ruta);
                    }}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {alerta.tipo === 'error' ? 'error' : 'info'}
                    </span>
                    <span>{alerta.mensaje}</span>
                  </button>
                ))}
              </div>
            )}
          </article>

          <article className="dash-card">
            <h2>Pendientes</h2>
            {panel.pendientes.length === 0 ? (
              <p className="dash-detalle">No hay pendientes operativos.</p>
            ) : (
              <div className="dash-lista">
                {panel.pendientes.map((pendiente) => (
                  <button
                    key={pendiente.id}
                    type="button"
                    className="dash-fila"
                    onClick={() => router.push(pendiente.ruta)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      assignment
                    </span>
                    <span className="dash-fila-textos">
                      <span className="dash-fila-titulo-item">{pendiente.titulo}</span>
                      <span className="dash-fila-detalle">{pendiente.detalle}</span>
                    </span>
                    <span
                      className="material-symbols-outlined dash-fila-chevron"
                      aria-hidden="true"
                    >
                      chevron_right
                    </span>
                  </button>
                ))}
              </div>
            )}
          </article>
        </section>

        <section className="dash-col dash-col-derecha">
          <article className="dash-card">
            <h2>Actividad reciente</h2>
            {auditoria === undefined || auditoria.length === 0 ? (
              <p className="dash-detalle">Sin movimientos registrados todavía.</p>
            ) : (
              <div className="dash-lista">
                {auditoria.slice(0, 8).map((fila) => (
                  <div key={fila.id} className="dash-actividad-fila">
                    <span className="dash-actividad-punto" aria-hidden="true" />
                    <div>
                      <p className="dash-fila-titulo-item">
                        {fila.accion.toLowerCase()} · {fila.entidad}
                      </p>
                      <p className="dash-fila-detalle">
                        {fila.usuario ?? 'Sistema'} · {new Date(fila.fecha).toLocaleString('es-CO')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </article>
        </section>
      </div>
    </DashboardShell>
  );
}
