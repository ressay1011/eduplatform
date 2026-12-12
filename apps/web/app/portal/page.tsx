'use client';

/**
 * Portal del estudiante y del acudiente. La API solo devuelve los estudiantes
 * vinculados a la cuenta; el selector cambia entre hijos cuando hay varios.
 */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorBanner } from '@/components/ErrorBanner';
import { SelectField } from '@/components/SelectField';
import { useSesion } from '@/hooks/useSesion';
import { getPortalEstudiantes, getPortalResumen } from '@/lib/academico';
import { cerrarSesion } from '@/lib/api';

export default function PortalPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: sesion, isError } = useSesion();
  const estudiantes = useQuery({
    queryKey: ['portal', 'estudiantes'],
    queryFn: getPortalEstudiantes,
    enabled: sesion?.tipo === 'colegio',
    retry: false,
  });
  const [estudianteId, setEstudianteId] = useState('');
  const [periodoId, setPeriodoId] = useState('');
  const resumen = useQuery({
    queryKey: ['portal', 'resumen', estudianteId, periodoId],
    queryFn: () => getPortalResumen(estudianteId, periodoId === '' ? undefined : periodoId),
    enabled: estudianteId !== '',
    retry: false,
  });

  useEffect(() => {
    if (isError) router.replace('/login');
  }, [isError, router]);

  useEffect(() => {
    if (estudianteId === '' && estudiantes.data?.[0] !== undefined) {
      setEstudianteId(estudiantes.data[0].id);
    }
  }, [estudiantes.data, estudianteId]);

  useEffect(() => {
    setPeriodoId('');
  }, [estudianteId]);

  async function salir(): Promise<void> {
    try {
      await cerrarSesion();
    } catch {
      // La cookie pudo expirar; igual salimos.
    }
    queryClient.clear();
    router.replace('/login');
  }

  if (sesion === undefined) {
    return (
      <main className="portal-pagina">
        <p className="m3-body-medium">Cargando tu portal…</p>
      </main>
    );
  }

  if (sesion.tipo === 'plataforma') {
    return (
      <main className="portal-pagina">
        <article className="dash-card">
          <h1>Portal del colegio</h1>
          <p className="dash-detalle">
            Esta cuenta es de plataforma y no tiene estudiantes vinculados.
          </p>
          <button type="button" className="per-btn per-btn--tonal" onClick={() => void salir()}>
            Cerrar sesión
          </button>
        </article>
      </main>
    );
  }

  const lista = estudiantes.data ?? [];
  const nombre =
    `${sesion.usuario.nombres} ${sesion.usuario.apellidos}`.trim() || sesion.usuario.usuario;
  const soloPortal =
    !sesion.esAdmin &&
    sesion.permisos.length > 0 &&
    sesion.permisos.every(
      (permiso) => permiso === 'portal.consultar' || permiso === 'horarios.ver',
    );

  return (
    <main className="portal-pagina">
      <header className="portal-cabecera">
        <div>
          <p className="dash-eyebrow">{sesion.colegio.nombre}</p>
          <h1>Mi portal</h1>
          <p>{nombre}</p>
        </div>
        <div className="portal-acciones">
          {soloPortal ? null : (
            <button
              type="button"
              className="per-btn per-btn--tonal"
              onClick={() => router.push('/dashboard')}
            >
              Ir al panel
            </button>
          )}
          <button type="button" className="per-btn per-btn--texto" onClick={() => void salir()}>
            Cerrar sesión
          </button>
        </div>
      </header>

      {estudiantes.error !== null ? (
        <ErrorBanner
          titulo="No se pudo abrir el portal"
          mensaje={
            estudiantes.error instanceof Error ? estudiantes.error.message : 'Revisa la API.'
          }
        />
      ) : null}

      {estudiantes.isLoading ? (
        <p className="dash-detalle">Buscando estudiantes vinculados…</p>
      ) : null}
      {estudiantes.data !== undefined && lista.length === 0 ? (
        <article className="dash-card">
          <h2>Sin estudiantes vinculados</h2>
          <p className="dash-detalle">
            Tu cuenta no tiene un estudiante propio ni hijos registrados. Pídele a secretaría que
            revise el vínculo.
          </p>
        </article>
      ) : null}

      {lista.length > 0 ? (
        <>
          <div className="portal-selector">
            <SelectField
              id="portal-estudiante"
              label="Estudiante"
              value={estudianteId}
              onChange={setEstudianteId}
              opciones={lista.map((estudiante) => ({
                valor: estudiante.id,
                texto: `${estudiante.apellidos}, ${estudiante.nombres} · ${estudiante.grupoNombre ?? 'sin grupo'}`,
              }))}
            />
            {resumen.data !== undefined && resumen.data.periodos.length > 0 ? (
              <SelectField
                id="portal-periodo"
                label="Período"
                value={periodoId}
                onChange={setPeriodoId}
                placeholder="Período actual"
                opciones={resumen.data.periodos.map((periodo) => ({
                  valor: periodo.id,
                  texto: `${periodo.nombre} (${periodo.estado})`,
                }))}
              />
            ) : null}
          </div>

          {resumen.error !== null ? (
            <ErrorBanner
              titulo="No se pudo cargar el resumen"
              mensaje={resumen.error instanceof Error ? resumen.error.message : 'Revisa la API.'}
              tono="aviso"
            />
          ) : null}

          {resumen.data !== undefined ? (
            <>
              <section className="dash-kpis">
                <article className="dash-kpi">
                  <p className="dash-kpi-label">PROMEDIO</p>
                  <p className="dash-kpi-valor">{resumen.data.promedio ?? '—'}</p>
                  <p className="dash-kpi-pie">{resumen.data.periodo?.nombre ?? 'Sin período'}</p>
                </article>
                <article className="dash-kpi">
                  <p className="dash-kpi-label">NIVEL</p>
                  <p className="dash-kpi-valor">{resumen.data.nivel ?? '—'}</p>
                  <p className="dash-kpi-pie">desempeño del período</p>
                </article>
                <article className="dash-kpi">
                  <p className="dash-kpi-label">GRUPO</p>
                  <p className="dash-kpi-valor">{resumen.data.estudiante.grupoNombre ?? '—'}</p>
                  <p className="dash-kpi-pie">{resumen.data.estudiante.sedeNombre ?? 'sin sede'}</p>
                </article>
                <article className="dash-kpi">
                  <p className="dash-kpi-label">CERTIFICADOS</p>
                  <p className="dash-kpi-valor">{resumen.data.certificados.length}</p>
                  <p className="dash-kpi-pie">disponibles</p>
                </article>
              </section>

              <div className="portal-columnas">
                <article className="dash-card">
                  <h2>Notas del período</h2>
                  {resumen.data.notas.length === 0 ? (
                    <p className="dash-detalle">Todavía no hay notas cerradas.</p>
                  ) : (
                    <div className="mod-tabla-envoltura">
                      <table className="mod-tabla">
                        <thead>
                          <tr>
                            <th>Área</th>
                            <th>Asignatura</th>
                            <th>Nota</th>
                            <th>Nivel</th>
                          </tr>
                        </thead>
                        <tbody>
                          {resumen.data.notas.map((nota, indice) => (
                            <tr key={`${nota.areaId}:${nota.asignaturaId ?? 'a'}:${indice}`}>
                              <td>{nota.areaNombre}</td>
                              <td>{nota.asignaturaNombre ?? '—'}</td>
                              <td>{nota.notaFinal ?? '—'}</td>
                              <td>{nota.nivelDesempeno ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>

                <article className="dash-card">
                  <h2>Horario</h2>
                  {resumen.data.horario.length === 0 ? (
                    <p className="dash-detalle">El horario aún no está publicado.</p>
                  ) : (
                    <div className="mod-tabla-envoltura">
                      <table className="mod-tabla">
                        <thead>
                          <tr>
                            <th>Día</th>
                            <th>Hora</th>
                            <th>Asignatura</th>
                            <th>Docente</th>
                          </tr>
                        </thead>
                        <tbody>
                          {resumen.data.horario.map((bloque) => (
                            <tr key={bloque.id}>
                              <td>{bloque.diaSemana}</td>
                              <td>
                                {bloque.horaInicio.slice(0, 5)}–{bloque.horaFin.slice(0, 5)}
                              </td>
                              <td>{bloque.asignaturaNombre}</td>
                              <td>{bloque.docenteNombre}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              </div>

              <article className="dash-card">
                <h2>Asistencia reciente</h2>
                {resumen.data.asistencia.length === 0 ? (
                  <p className="dash-detalle">No hay registros de asistencia.</p>
                ) : (
                  <div className="mod-tabla-envoltura">
                    <table className="mod-tabla">
                      <thead>
                        <tr>
                          <th>Fecha</th>
                          <th>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {resumen.data.asistencia.map((fila) => (
                          <tr key={fila.fecha}>
                            <td>{fila.fecha}</td>
                            <td>{fila.estado}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>

              <article className="dash-card">
                <h2>Certificados</h2>
                {resumen.data.certificados.length === 0 ? (
                  <p className="dash-detalle">No hay certificados emitidos.</p>
                ) : (
                  <div className="mod-lista">
                    {resumen.data.certificados.map((certificado) => (
                      <a
                        key={certificado.id}
                        className="mod-enlace"
                        href={`/verificar/${encodeURIComponent(certificado.codigoVerificacion)}`}
                      >
                        {certificado.nombre} · {certificado.tipo} ·{' '}
                        {new Date(certificado.fechaGeneracion).toLocaleDateString('es-CO')}
                      </a>
                    ))}
                  </div>
                )}
              </article>
            </>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
