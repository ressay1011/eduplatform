'use client';

/** Horarios — bloques del año y asignación por grupo/docente. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Jornada, TipoBloque } from '@eduplatform/types';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { SelectField } from '@/components/SelectField';
import { TextField } from '@/components/TextField';
import {
  crearBloque,
  crearHorario,
  eliminarHorario,
  getPanorama,
  listarHorarios,
} from '@/lib/academico';

type JornadaBloque = Exclude<Jornada, 'FIN_SEMANA'>;

const DIAS = [
  { valor: '1', texto: 'Lunes' },
  { valor: '2', texto: 'Martes' },
  { valor: '3', texto: 'Miércoles' },
  { valor: '4', texto: 'Jueves' },
  { valor: '5', texto: 'Viernes' },
  { valor: '6', texto: 'Sábado' },
];
const JORNADAS = [
  { valor: Jornada.MANANA, texto: 'Mañana' },
  { valor: Jornada.TARDE, texto: 'Tarde' },
  { valor: Jornada.UNICA, texto: 'Única' },
  { valor: Jornada.COMPLETA, texto: 'Completa' },
  { valor: Jornada.NOCTURNA, texto: 'Nocturna' },
];
const TIPOS = [
  { valor: TipoBloque.CLASE, texto: 'Clase' },
  { valor: TipoBloque.DESCANSO, texto: 'Descanso' },
  { valor: TipoBloque.ALMUERZO, texto: 'Almuerzo' },
];

export default function HorariosPage() {
  const panorama = useQuery({
    queryKey: ['academico', 'panorama'],
    queryFn: getPanorama,
    staleTime: 15_000,
  });
  const [grupoFiltro, setGrupoFiltro] = useState('');
  const [docenteFiltro, setDocenteFiltro] = useState('');
  const horarios = useQuery({
    queryKey: ['horarios', grupoFiltro, docenteFiltro],
    queryFn: () =>
      listarHorarios({
        ...(grupoFiltro !== '' ? { grupoId: grupoFiltro } : {}),
        ...(docenteFiltro !== '' ? { docenteId: docenteFiltro } : {}),
      }),
    staleTime: 10_000,
  });

  const [fallo, setFallo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [jornadaBloque, setJornadaBloque] = useState<JornadaBloque>(Jornada.MANANA);
  const [dia, setDia] = useState('1');
  const [numero, setNumero] = useState('1');
  const [inicio, setInicio] = useState('07:00');
  const [fin, setFin] = useState('08:30');
  const [tipo, setTipo] = useState<string>(TipoBloque.CLASE);
  const [hBloque, setHBloque] = useState('');
  const [hGrupo, setHGrupo] = useState('');
  const [hAsignatura, setHAsignatura] = useState('');
  const [hDocente, setHDocente] = useState('');

  const data = panorama.data;
  const bloques = data?.bloques ?? [];
  const grupos = data?.grupos ?? [];
  const asignaturas = data?.asignaturas ?? [];
  const docentes = data?.docentes ?? [];

  async function ejecutar(accion: () => Promise<unknown>, mensaje: string): Promise<void> {
    setEnviando(true);
    setFallo(null);
    try {
      await accion();
      setAviso(mensaje);
      await Promise.all([panorama.refetch(), horarios.refetch()]);
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <DashboardShell seccion="horarios" breadcrumb="Colegio · Horarios">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Tiempo escolar</p>
        <h1>Horarios</h1>
        <p>Primero define los bloques del día; luego asigna cada clase a un grupo y docente.</p>
      </section>

      {fallo !== null ? <ErrorBanner titulo="No se pudo guardar" mensaje={fallo} /> : null}
      {aviso !== null ? <p className="aviso-guardado">{aviso}</p> : null}
      {panorama.error !== null ? (
        <ErrorBanner
          titulo="No se pudo cargar la estructura"
          mensaje={panorama.error instanceof Error ? panorama.error.message : 'Revisa la API.'}
        />
      ) : null}

      <article className="dash-card">
        <h2>Bloques del año</h2>
        {bloques.length === 0 ? (
          <p className="dash-detalle">
            Aún no hay bloques. Crea el primero para poder asignar clases.
          </p>
        ) : (
          <div className="mod-chips">
            {bloques.map((bloque) => (
              <span key={bloque.id} className="m3-chip">
                {bloque.diaSemana} · {bloque.numeroBloque} · {bloque.horaInicio.slice(0, 5)}–
                {bloque.horaFin.slice(0, 5)} · {bloque.tipo}
              </span>
            ))}
          </div>
        )}
        <details className="mod-form">
          <summary>Nuevo bloque</summary>
          <div className="mod-grid">
            <SelectField
              id="b-jornada"
              label="Jornada"
              value={jornadaBloque}
              onChange={(valor) => setJornadaBloque(valor as JornadaBloque)}
              opciones={JORNADAS}
            />
            <SelectField id="b-dia" label="Día" value={dia} onChange={setDia} opciones={DIAS} />
            <TextField id="b-numero" label="Número de bloque" value={numero} onChange={setNumero} />
            <TextField id="b-inicio" label="Hora inicio" value={inicio} onChange={setInicio} />
            <TextField id="b-fin" label="Hora fin" value={fin} onChange={setFin} />
            <SelectField
              id="b-tipo"
              label="Tipo"
              value={tipo}
              onChange={setTipo}
              opciones={TIPOS}
            />
          </div>
          <M3Button
            icono="add"
            disabled={enviando}
            onClick={() =>
              ejecutar(
                () =>
                  crearBloque({
                    jornada: jornadaBloque,
                    diaSemana: Number(dia),
                    numeroBloque: Number(numero),
                    horaInicio: inicio,
                    horaFin: fin,
                    tipo: tipo as TipoBloque,
                  }),
                'Bloque creado',
              )
            }
          >
            Crear bloque
          </M3Button>
        </details>
      </article>

      <article className="dash-card">
        <h2>Clases asignadas</h2>
        <div className="mod-grid">
          <SelectField
            id="f-grupo"
            label="Filtrar por grupo"
            value={grupoFiltro}
            onChange={setGrupoFiltro}
            placeholder="Todos los grupos"
            opciones={grupos.map((grupo) => ({ valor: grupo.id, texto: grupo.nombre }))}
          />
          <SelectField
            id="f-docente"
            label="Filtrar por docente"
            value={docenteFiltro}
            onChange={setDocenteFiltro}
            placeholder="Todos los docentes"
            opciones={docentes.map((docente) => ({ valor: docente.id, texto: docente.nombre }))}
          />
        </div>
        {horarios.isLoading ? <p className="dash-detalle">Cargando horarios…</p> : null}
        {horarios.data !== undefined && horarios.data.length === 0 ? (
          <p className="dash-detalle">No hay clases para este filtro.</p>
        ) : null}
        {horarios.data !== undefined && horarios.data.length > 0 ? (
          <div className="mod-tabla-envoltura">
            <table className="mod-tabla">
              <thead>
                <tr>
                  <th>Día</th>
                  <th>Hora</th>
                  <th>Grupo</th>
                  <th>Asignatura</th>
                  <th>Docente</th>
                  <th>Aula</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {horarios.data.map((fila) => (
                  <tr key={fila.id}>
                    <td>{fila.diaSemana}</td>
                    <td>
                      {fila.horaInicio.slice(0, 5)}–{fila.horaFin.slice(0, 5)}
                    </td>
                    <td>{fila.grupoNombre}</td>
                    <td>{fila.asignaturaNombre}</td>
                    <td>{fila.docenteNombre}</td>
                    <td>{fila.aulaNombre ?? '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="mod-icono-peligro"
                        aria-label="Eliminar horario"
                        disabled={enviando}
                        onClick={() =>
                          ejecutar(() => eliminarHorario(fila.id), 'Horario eliminado')
                        }
                      >
                        <span className="material-symbols-outlined">delete</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <details className="mod-form">
          <summary>Asignar una clase</summary>
          <div className="mod-grid">
            <SelectField
              id="h-bloque"
              label="Bloque"
              value={hBloque}
              onChange={setHBloque}
              placeholder="Elige un bloque"
              opciones={bloques.map((bloque) => ({
                valor: bloque.id,
                texto: `${bloque.diaSemana} · ${bloque.horaInicio.slice(0, 5)} · ${bloque.jornada}`,
              }))}
            />
            <SelectField
              id="h-grupo"
              label="Grupo"
              value={hGrupo}
              onChange={setHGrupo}
              placeholder="Elige un grupo"
              opciones={grupos.map((grupo) => ({ valor: grupo.id, texto: grupo.nombre }))}
            />
            <SelectField
              id="h-asignatura"
              label="Asignatura"
              value={hAsignatura}
              onChange={setHAsignatura}
              placeholder="Elige una asignatura"
              opciones={asignaturas.map((asignatura) => ({
                valor: asignatura.id,
                texto: asignatura.nombre,
              }))}
            />
            <SelectField
              id="h-docente"
              label="Docente"
              value={hDocente}
              onChange={setHDocente}
              placeholder="Elige un docente"
              opciones={docentes.map((docente) => ({ valor: docente.id, texto: docente.nombre }))}
            />
          </div>
          <M3Button
            icono="event_available"
            disabled={
              enviando || hBloque === '' || hGrupo === '' || hAsignatura === '' || hDocente === ''
            }
            onClick={() =>
              ejecutar(
                () =>
                  crearHorario({
                    bloqueId: hBloque,
                    grupoId: hGrupo,
                    asignaturaId: hAsignatura,
                    docenteId: hDocente,
                  }),
                'Clase asignada',
              )
            }
          >
            Asignar clase
          </M3Button>
        </details>
      </article>
    </DashboardShell>
  );
}
