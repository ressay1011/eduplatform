'use client';

/**
 * Consulta de notas cerradas — vista de coordinación y rectoría. No edita
 * planillas: lee `notas_periodo` y permite cerrar el período de un grupo.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { SelectField } from '@/components/SelectField';
import { useSesion } from '@/hooks/useSesion';
import { cerrarPeriodo, getConsultaNotas, getEstructura, reabrirPeriodo } from '@/lib/academico';

export default function ConsultaNotasPage() {
  const { data: sesion } = useSesion();
  const estructura = useQuery({
    queryKey: ['academico', 'estructura'],
    queryFn: getEstructura,
    staleTime: 30_000,
  });
  const [grupoId, setGrupoId] = useState('');
  const [periodoId, setPeriodoId] = useState('');
  const [fallo, setFallo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (grupoId === '' && estructura.data?.grupos[0] !== undefined) {
      setGrupoId(estructura.data.grupos[0].id);
    }
    if (periodoId === '' && estructura.data?.periodos[0] !== undefined) {
      setPeriodoId(estructura.data.periodos[0].id);
    }
  }, [estructura.data, grupoId, periodoId]);

  const consulta = useQuery({
    queryKey: ['calificaciones', 'consulta', grupoId, periodoId],
    queryFn: () => getConsultaNotas(grupoId, periodoId),
    enabled: grupoId !== '' && periodoId !== '',
  });

  const grupos = estructura.data?.grupos ?? [];
  const periodos = estructura.data?.periodos ?? [];
  const puedeCerrar =
    sesion?.tipo === 'colegio' &&
    (sesion.esAdmin || sesion.permisos.includes('calificaciones.cerrar_anticipado'));
  const periodoSeleccionado = periodos.find((periodo) => periodo.id === periodoId);

  async function cerrar(): Promise<void> {
    setEnviando(true);
    setFallo(null);
    try {
      const resultado = await cerrarPeriodo(periodoId, grupoId);
      setAviso(
        `Período cerrado: ${resultado.notas} notas, ${resultado.estudiantes} estudiantes, ${resultado.sinCalificar} sin calificar.`,
      );
      await Promise.all([consulta.refetch(), estructura.refetch()]);
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo cerrar el período');
    } finally {
      setEnviando(false);
    }
  }

  async function reabrir(): Promise<void> {
    setEnviando(true);
    setFallo(null);
    try {
      await reabrirPeriodo(periodoId);
      setAviso('Período reabierto. Ya se pueden corregir notas.');
      await Promise.all([consulta.refetch(), estructura.refetch()]);
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo reabrir el período');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <DashboardShell seccion="calificaciones" breadcrumb="Colegio · Calificaciones · Consulta">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Coordinación académica</p>
        <h1>Consulta de notas</h1>
        <p>Notas cerradas por período y grupo. La planilla se edita desde la carga del docente.</p>
      </section>

      {fallo !== null ? <ErrorBanner titulo="No se pudo cerrar" mensaje={fallo} /> : null}
      {aviso !== null ? <p className="aviso-guardado">{aviso}</p> : null}
      {estructura.error !== null ? (
        <ErrorBanner
          titulo="No se pudo cargar la estructura"
          mensaje={estructura.error instanceof Error ? estructura.error.message : 'Revisa la API.'}
        />
      ) : null}

      <article className="dash-card">
        <div className="mod-grid">
          <SelectField
            id="consulta-grupo"
            label="Grupo"
            value={grupoId}
            onChange={setGrupoId}
            placeholder="Elige un grupo"
            opciones={grupos.map((grupo) => ({ valor: grupo.id, texto: grupo.nombre }))}
          />
          <SelectField
            id="consulta-periodo"
            label="Período"
            value={periodoId}
            onChange={setPeriodoId}
            placeholder="Elige un período"
            opciones={periodos.map((periodo) => ({
              valor: periodo.id,
              texto: `${periodo.nombre} (${periodo.estado})`,
            }))}
          />
        </div>
        <div className="mod-acciones-fila">
          {puedeCerrar &&
          grupoId !== '' &&
          periodoId !== '' &&
          periodoSeleccionado?.estado !== 'CERRADO' ? (
            <M3Button
              variante="tonal"
              icono="lock"
              disabled={enviando}
              onClick={() => void cerrar()}
            >
              {enviando ? 'Cerrando…' : 'Cerrar período del grupo'}
            </M3Button>
          ) : null}
          {puedeCerrar && periodoId !== '' && periodoSeleccionado?.estado === 'CERRADO' ? (
            <M3Button
              variante="outlined"
              icono="lock_open"
              disabled={enviando}
              onClick={() => void reabrir()}
            >
              {enviando ? 'Reabriendo…' : 'Reabrir período'}
            </M3Button>
          ) : null}
        </div>
      </article>

      <article className="dash-card">
        <h2>Notas</h2>
        {consulta.isLoading ? <p className="dash-detalle">Cargando notas…</p> : null}
        {consulta.error !== null ? (
          <ErrorBanner
            titulo="No se pudieron cargar las notas"
            mensaje={consulta.error instanceof Error ? consulta.error.message : 'Revisa la API.'}
          />
        ) : null}
        {consulta.data !== undefined && consulta.data.length === 0 ? (
          <p className="dash-detalle">
            No hay notas cerradas para ese grupo y período. Cierra la planilla desde la carga del
            docente.
          </p>
        ) : null}
        {consulta.data !== undefined && consulta.data.length > 0 ? (
          <div className="mod-tabla-envoltura">
            <table className="mod-tabla">
              <thead>
                <tr>
                  <th>Estudiante</th>
                  <th>Área</th>
                  <th>Asignatura</th>
                  <th>Nota</th>
                  <th>Nivel</th>
                  <th>Fallas</th>
                </tr>
              </thead>
              <tbody>
                {consulta.data.map((fila, indice) => (
                  <tr
                    key={`${fila.estudianteId}:${fila.areaId}:${fila.asignaturaId ?? 'area'}:${indice}`}
                  >
                    <td>
                      {fila.apellidos}, {fila.nombres}
                    </td>
                    <td>{fila.areaNombre}</td>
                    <td>{fila.asignaturaNombre ?? '—'}</td>
                    <td>{fila.notaFinal ?? '—'}</td>
                    <td>{fila.nivelDesempeno ?? '—'}</td>
                    <td>{fila.fallas}</td>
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
