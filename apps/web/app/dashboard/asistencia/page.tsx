'use client';

/** Asistencia — lista diaria por grupo, con guardado idempotente. */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EstadoAsistencia, hoyLocal } from '@eduplatform/types';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { SelectField } from '@/components/SelectField';
import {
  getAsistencia,
  getCargasCalificacion,
  getEstructura,
  guardarAsistencia,
} from '@/lib/academico';
import { useSesion } from '@/hooks/useSesion';

const ESTADOS = [
  { valor: EstadoAsistencia.PRESENTE, texto: 'Presente' },
  { valor: EstadoAsistencia.AUSENTE, texto: 'Ausente' },
  { valor: EstadoAsistencia.AUSENTE_JUSTIFICADO, texto: 'Justificado' },
  { valor: EstadoAsistencia.TARDE, texto: 'Tarde' },
];

export default function AsistenciaPage() {
  const { data: sesion } = useSesion();
  const puedeRegistrar =
    sesion?.tipo === 'colegio' &&
    (sesion.esAdmin || sesion.permisos.includes('asistencia.registrar'));
  const esDocente =
    sesion?.tipo === 'colegio' &&
    !sesion.esAdmin &&
    sesion.permisos.includes('calificaciones.ver_propias') &&
    !sesion.permisos.includes('calificaciones.ver_todas');
  const estructura = useQuery({
    queryKey: ['academico', 'estructura'],
    queryFn: getEstructura,
    staleTime: 30_000,
  });
  const [grupoId, setGrupoId] = useState('');
  const [fecha, setFecha] = useState(hoyLocal());
  const [estados, setEstados] = useState<Record<string, EstadoAsistencia>>({});
  const [fallo, setFallo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const cargas = useQuery({
    queryKey: ['calificaciones', 'cargas'],
    queryFn: getCargasCalificacion,
    enabled: esDocente,
  });

  const planilla = useQuery({
    queryKey: ['asistencia', grupoId, fecha],
    queryFn: () => getAsistencia(grupoId, fecha),
    enabled: grupoId !== '' && fecha !== '',
  });

  const grupos = estructura.data?.grupos ?? [];
  const idsPermitidos = esDocente
    ? new Set((cargas.data ?? []).map((carga) => carga.grupoId))
    : null;
  const gruposVisibles =
    idsPermitidos === null ? grupos : grupos.filter((grupo) => idsPermitidos.has(grupo.id));

  useEffect(() => {
    const primero = gruposVisibles[0]?.id;
    if (grupoId === '' && primero !== undefined) setGrupoId(primero);
  }, [gruposVisibles, grupoId]);

  useEffect(() => {
    if (planilla.data === undefined) {
      setEstados({});
      return;
    }
    const siguiente: Record<string, EstadoAsistencia> = {};
    for (const estudiante of planilla.data.estudiantes) {
      if (estudiante.estado !== null) siguiente[estudiante.estudianteId] = estudiante.estado;
    }
    setEstados(siguiente);
  }, [planilla.data]);

  async function guardar(): Promise<void> {
    setEnviando(true);
    setFallo(null);
    try {
      const registros = Object.entries(estados).map(([estudianteId, estado]) => ({
        estudianteId,
        estado,
      }));
      if (registros.length === 0) {
        setFallo('Marca al menos un estudiante antes de guardar.');
        return;
      }
      await guardarAsistencia({ grupoId, fecha, registros });
      setAviso(`Asistencia guardada: ${registros.length} estudiantes.`);
      await planilla.refetch();
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo guardar la asistencia');
    } finally {
      setEnviando(false);
    }
  }

  function marcarTodos(): void {
    if (planilla.data === undefined) return;
    const siguiente: Record<string, EstadoAsistencia> = {};
    for (const estudiante of planilla.data.estudiantes) {
      siguiente[estudiante.estudianteId] = EstadoAsistencia.PRESENTE;
    }
    setEstados(siguiente);
  }

  const resumen = planilla.data?.resumen;

  return (
    <DashboardShell seccion="asistencia" breadcrumb="Colegio · Asistencia">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Vida escolar</p>
        <h1>Asistencia</h1>
        <p>Registra la lista del día por grupo. Puedes corregirla mientras el día siga abierto.</p>
      </section>

      {fallo !== null ? <ErrorBanner titulo="No se pudo guardar" mensaje={fallo} /> : null}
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
            id="asistencia-grupo"
            label="Grupo"
            value={grupoId}
            onChange={setGrupoId}
            placeholder="Elige un grupo"
            opciones={gruposVisibles.map((grupo) => ({ valor: grupo.id, texto: grupo.nombre }))}
          />
          <div className="mod-campo-fecha">
            <label htmlFor="asistencia-fecha" className="m3-select-label">
              Fecha
            </label>
            <input
              id="asistencia-fecha"
              className="mod-fecha"
              type="date"
              value={fecha}
              onChange={(evento) => setFecha(evento.target.value)}
            />
          </div>
        </div>
        <div className="mod-acciones-fila">
          {puedeRegistrar ? (
            <M3Button
              variante="tonal"
              icono="done_all"
              onClick={marcarTodos}
              disabled={planilla.data === undefined}
            >
              Marcar todos presentes
            </M3Button>
          ) : (
            <span className="dash-detalle">
              Tu rol puede consultar la lista; solo el docente o el administrador la registra.
            </span>
          )}
          {resumen !== undefined ? (
            <span className="dash-detalle">
              {resumen.presentes} presentes · {resumen.ausentes} ausentes · {resumen.justificados}{' '}
              justificados · {resumen.tarde} tarde · {resumen.sinRegistrar} sin registrar
            </span>
          ) : null}
        </div>
      </article>

      <article className="dash-card">
        <h2>{planilla.data?.grupoNombre ?? 'Lista del día'}</h2>
        {planilla.isLoading ? <p className="dash-detalle">Cargando estudiantes…</p> : null}
        {planilla.error !== null ? (
          <ErrorBanner
            titulo="No se pudo cargar la lista"
            mensaje={planilla.error instanceof Error ? planilla.error.message : 'Revisa la API.'}
          />
        ) : null}
        {planilla.data !== undefined && planilla.data.estudiantes.length === 0 ? (
          <p className="dash-detalle">No hay estudiantes matriculados en este grupo.</p>
        ) : null}
        {planilla.data !== undefined && planilla.data.estudiantes.length > 0 ? (
          <>
            <div className="mod-tabla-envoltura">
              <table className="mod-tabla">
                <thead>
                  <tr>
                    <th>Estudiante</th>
                    <th>Documento</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {planilla.data.estudiantes.map((estudiante) => (
                    <tr key={estudiante.estudianteId}>
                      <td>
                        {estudiante.apellidos}, {estudiante.nombres}
                      </td>
                      <td>{estudiante.numeroDocumento}</td>
                      <td>
                        <select
                          className="mod-select-estado"
                          aria-label={`Asistencia de ${estudiante.nombres} ${estudiante.apellidos}`}
                          disabled={!puedeRegistrar}
                          value={estados[estudiante.estudianteId] ?? ''}
                          onChange={(evento) =>
                            setEstados((actual) => ({
                              ...actual,
                              [estudiante.estudianteId]: evento.target.value as EstadoAsistencia,
                            }))
                          }
                        >
                          <option value="" disabled>
                            Sin registrar
                          </option>
                          {ESTADOS.map((estado) => (
                            <option key={estado.valor} value={estado.valor}>
                              {estado.texto}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {puedeRegistrar ? (
              <M3Button icono="save" disabled={enviando} onClick={() => void guardar()}>
                Guardar asistencia
              </M3Button>
            ) : null}
          </>
        ) : null}
      </article>
    </DashboardShell>
  );
}
