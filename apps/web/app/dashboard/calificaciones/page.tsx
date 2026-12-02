'use client';

/**
 * Calificaciones — el docente elige una de sus cargas y un período, define
 * evaluaciones y registra la planilla. Coordinación entra por Consulta.
 */
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { SelectField } from '@/components/SelectField';
import { TextField } from '@/components/TextField';
import { useSesion } from '@/hooks/useSesion';
import {
  actualizarEvaluacion,
  crearEvaluacion,
  eliminarEvaluacion,
  getCargasCalificacion,
  getPeriodosCarga,
  getPlanilla,
  guardarNotas,
} from '@/lib/academico';
import type { EvaluacionCalificacion } from '@eduplatform/types';

export default function CalificacionesPage() {
  const router = useRouter();
  const { data: sesion } = useSesion();
  const puedePropia =
    sesion?.tipo === 'colegio' && sesion.esAdmin
      ? true
      : sesion?.tipo === 'colegio' && sesion.permisos.includes('calificaciones.ver_propias');
  const puedeTodas =
    sesion?.tipo === 'colegio' && sesion.permisos.includes('calificaciones.ver_todas');

  useEffect(() => {
    if (sesion !== undefined && !puedePropia && puedeTodas === true) {
      router.replace('/dashboard/calificaciones/consulta');
    }
  }, [puedePropia, puedeTodas, router, sesion]);

  const cargas = useQuery({
    queryKey: ['calificaciones', 'cargas'],
    queryFn: getCargasCalificacion,
    enabled: puedePropia === true,
  });
  const [cargaId, setCargaId] = useState('');
  const [periodoId, setPeriodoId] = useState('');
  const periodos = useQuery({
    queryKey: ['calificaciones', 'periodos', cargaId],
    queryFn: () => getPeriodosCarga(cargaId),
    enabled: cargaId !== '',
  });
  const planilla = useQuery({
    queryKey: ['calificaciones', 'planilla', cargaId, periodoId],
    queryFn: () => getPlanilla(cargaId, periodoId),
    enabled: cargaId !== '' && periodoId !== '',
  });

  const [notas, setNotas] = useState<Record<string, string>>({});
  const [nuevaEval, setNuevaEval] = useState('');
  const [porcentaje, setPorcentaje] = useState('20');
  const [fecha, setFecha] = useState('');
  const [evalEditando, setEvalEditando] = useState<EvaluacionCalificacion | null>(null);
  const [editNombre, setEditNombre] = useState('');
  const [editPorcentaje, setEditPorcentaje] = useState('');
  const [fallo, setFallo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (periodoId === '') {
      const activo = periodos.data?.find((periodo) => periodo.estado === 'ACTIVO');
      const primero = activo ?? periodos.data?.[0];
      if (primero !== undefined) setPeriodoId(primero.id);
    }
  }, [periodos.data, periodoId]);

  useEffect(() => {
    if (planilla.data === undefined) {
      setNotas({});
      return;
    }
    const siguiente: Record<string, string> = {};
    for (const estudiante of planilla.data.estudiantes) {
      for (const evaluacion of planilla.data.evaluaciones) {
        const valor = estudiante.notas[evaluacion.id];
        siguiente[`${evaluacion.id}:${estudiante.estudianteId}`] =
          valor === null || valor === undefined ? '' : String(valor);
      }
    }
    setNotas(siguiente);
  }, [planilla.data]);

  const cerrada = planilla.data?.periodo.estado === 'CERRADO';
  const totalPorcentaje = useMemo(
    () => (planilla.data?.evaluaciones ?? []).reduce((suma, ev) => suma + ev.porcentaje, 0),
    [planilla.data],
  );

  async function ejecutar(accion: () => Promise<unknown>, mensaje: string): Promise<void> {
    setEnviando(true);
    setFallo(null);
    try {
      await accion();
      setAviso(mensaje);
      await planilla.refetch();
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <DashboardShell seccion="calificaciones" breadcrumb="Colegio · Calificaciones">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Trabajo de aula</p>
        <h1>Calificaciones</h1>
        <p>Selecciona una carga, define las evaluaciones y guarda la planilla del período.</p>
      </section>

      {fallo !== null ? <ErrorBanner titulo="No se pudo guardar" mensaje={fallo} /> : null}
      {aviso !== null ? <p className="aviso-guardado">{aviso}</p> : null}
      {cargas.error !== null ? (
        <ErrorBanner
          titulo="No se pudieron cargar tus cargas"
          mensaje={cargas.error instanceof Error ? cargas.error.message : 'Revisa la API.'}
        />
      ) : null}

      <article className="dash-card">
        <h2>Carga y período</h2>
        <div className="mod-grid">
          <SelectField
            id="c-carga"
            label="Carga académica"
            value={cargaId}
            onChange={(valor) => {
              setCargaId(valor);
              setPeriodoId('');
            }}
            placeholder="Elige una carga"
            opciones={(cargas.data ?? []).map((carga) => ({
              valor: carga.id,
              texto: `${carga.grupoNombre} · ${carga.asignaturaNombre}`,
            }))}
          />
          <SelectField
            id="c-periodo"
            label="Período"
            value={periodoId}
            onChange={setPeriodoId}
            placeholder="Elige un período"
            opciones={(periodos.data ?? []).map((periodo) => ({
              valor: periodo.id,
              texto: `${periodo.nombre} (${periodo.estado})`,
            }))}
          />
        </div>
        {cargas.data !== undefined && cargas.data.length === 0 ? (
          <p className="dash-detalle">
            Todavía no tienes cargas. Pídele al administrador que asigne una en Académico.
          </p>
        ) : null}
      </article>

      {planilla.data !== undefined ? (
        <>
          <article className="dash-card">
            <div className="dash-fila-titulo">
              <div>
                <h2>
                  {planilla.data.carga.grupoNombre} · {planilla.data.carga.asignaturaNombre}
                </h2>
                <p className="dash-detalle">
                  {planilla.data.periodo.nombre} · {planilla.data.estudiantes.length} estudiantes ·{' '}
                  {totalPorcentaje}% de evaluaciones
                </p>
              </div>
              <span className="dash-chip">{planilla.data.periodo.estado}</span>
            </div>
            {cerrada ? (
              <p className="dash-detalle">
                El período está cerrado: la planilla es de solo lectura.
              </p>
            ) : null}

            <details className="mod-form">
              <summary>Nueva evaluación</summary>
              <div className="mod-grid">
                <TextField
                  id="e-nombre"
                  label="Nombre (ej. Taller 1)"
                  value={nuevaEval}
                  onChange={setNuevaEval}
                />
                <TextField
                  id="e-porcentaje"
                  label="Porcentaje"
                  value={porcentaje}
                  onChange={setPorcentaje}
                />
                <TextField
                  id="e-fecha"
                  label="Fecha (AAAA-MM-DD)"
                  value={fecha}
                  onChange={setFecha}
                />
              </div>
              <M3Button
                icono="add"
                disabled={enviando || nuevaEval.trim().length < 2}
                onClick={() =>
                  ejecutar(async () => {
                    await crearEvaluacion(cargaId, {
                      periodoId,
                      nombre: nuevaEval.trim(),
                      porcentaje: Number(porcentaje),
                      ...(fecha !== '' ? { fecha } : {}),
                    });
                    setNuevaEval('');
                  }, 'Evaluación creada')
                }
              >
                Crear evaluación
              </M3Button>
            </details>

            {evalEditando !== null ? (
              <div className="mod-form">
                <p className="dash-detalle">
                  Editando <strong>{evalEditando.nombre}</strong>
                </p>
                <div className="mod-grid">
                  <TextField
                    id="edit-e-nombre"
                    label="Nombre"
                    value={editNombre}
                    onChange={setEditNombre}
                  />
                  <TextField
                    id="edit-e-porcentaje"
                    label="Porcentaje"
                    value={editPorcentaje}
                    onChange={setEditPorcentaje}
                  />
                </div>
                <div className="mod-acciones-fila">
                  <M3Button
                    icono="save"
                    disabled={enviando}
                    onClick={() =>
                      ejecutar(async () => {
                        await actualizarEvaluacion(evalEditando.id, {
                          nombre: editNombre.trim(),
                          porcentaje: Number(editPorcentaje),
                        });
                        setEvalEditando(null);
                      }, 'Evaluación actualizada')
                    }
                  >
                    Guardar cambios
                  </M3Button>
                  <M3Button variante="text" onClick={() => setEvalEditando(null)}>
                    Cancelar
                  </M3Button>
                </div>
              </div>
            ) : null}

            {planilla.data.evaluaciones.length === 0 ? (
              <p className="dash-detalle">Crea la primera evaluación para empezar a calificar.</p>
            ) : (
              <div className="mod-tabla-envoltura">
                <table className="mod-tabla">
                  <thead>
                    <tr>
                      <th>Estudiante</th>
                      {planilla.data.evaluaciones.map((evaluacion) => (
                        <th key={evaluacion.id}>
                          <span>{evaluacion.nombre}</span>
                          <small>{evaluacion.porcentaje}%</small>
                          {!cerrada ? (
                            <button
                              type="button"
                              className="mod-icono-peligro"
                              aria-label={`Editar ${evaluacion.nombre}`}
                              disabled={enviando}
                              onClick={() => {
                                setEvalEditando(evaluacion);
                                setEditNombre(evaluacion.nombre);
                                setEditPorcentaje(String(evaluacion.porcentaje));
                              }}
                            >
                              <span className="material-symbols-outlined">edit</span>
                            </button>
                          ) : null}
                          {!cerrada ? (
                            <button
                              type="button"
                              className="mod-icono-peligro"
                              aria-label={`Eliminar ${evaluacion.nombre}`}
                              disabled={enviando}
                              onClick={() =>
                                ejecutar(
                                  () => eliminarEvaluacion(evaluacion.id),
                                  'Evaluación eliminada',
                                )
                              }
                            >
                              <span className="material-symbols-outlined">delete</span>
                            </button>
                          ) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {planilla.data.estudiantes.map((estudiante) => (
                      <tr key={estudiante.estudianteId}>
                        <td>
                          {estudiante.apellidos}, {estudiante.nombres}
                        </td>
                        {planilla.data?.evaluaciones.map((evaluacion) => {
                          const clave = `${evaluacion.id}:${estudiante.estudianteId}`;
                          return (
                            <td key={clave}>
                              <input
                                className="mod-nota"
                                inputMode="decimal"
                                aria-label={`Nota de ${estudiante.nombres} en ${evaluacion.nombre}`}
                                value={notas[clave] ?? ''}
                                disabled={cerrada || enviando}
                                onChange={(evento) =>
                                  setNotas((actual) => ({
                                    ...actual,
                                    [clave]: evento.target.value,
                                  }))
                                }
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {planilla.data.evaluaciones.length > 0 && !cerrada ? (
              <M3Button
                icono="save"
                disabled={enviando}
                onClick={() =>
                  ejecutar(async () => {
                    const filas = Object.entries(notas).flatMap(([clave, valor]) => {
                      const [evaluacionId, estudianteId] = clave.split(':');
                      if (evaluacionId === undefined || estudianteId === undefined) return [];
                      return [
                        {
                          evaluacionId,
                          estudianteId,
                          nota: valor.trim() === '' ? null : Number(valor.replace(',', '.')),
                        },
                      ];
                    });
                    await guardarNotas(cargaId, { periodoId, notas: filas });
                  }, 'Notas guardadas')
                }
              >
                Guardar planilla
              </M3Button>
            ) : null}
          </article>
        </>
      ) : null}
    </DashboardShell>
  );
}
