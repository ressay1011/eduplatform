'use client';

/**
 * Académico — estructura mínima para operar el año: áreas, asignaturas,
 * grupos y cargas. Las aulas y bloques se administran en Horarios.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { SelectField } from '@/components/SelectField';
import { TextField } from '@/components/TextField';
import {
  actualizarPeriodo,
  activarAnio,
  crearAnio,
  crearArea,
  crearAsignatura,
  crearAula,
  crearCarga,
  crearGrupo,
  crearPeriodo,
  eliminarAula,
  eliminarCarga,
  eliminarGrupo,
  getPanorama,
} from '@/lib/academico';
import { Jornada } from '@eduplatform/types';

const JORNADAS = [
  { valor: Jornada.MANANA, texto: 'Mañana' },
  { valor: Jornada.TARDE, texto: 'Tarde' },
  { valor: Jornada.UNICA, texto: 'Única' },
  { valor: Jornada.COMPLETA, texto: 'Completa' },
  { valor: Jornada.NOCTURNA, texto: 'Nocturna' },
];

export default function AcademicoPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['academico', 'panorama'],
    queryFn: getPanorama,
    staleTime: 15_000,
  });
  const [aviso, setAviso] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const [areaNombre, setAreaNombre] = useState('');
  const [asignaturaNombre, setAsignaturaNombre] = useState('');
  const [asignaturaArea, setAsignaturaArea] = useState('');
  const [asignaturaGrado, setAsignaturaGrado] = useState('');
  const [intensidad, setIntensidad] = useState('4');
  const [grupoSede, setGrupoSede] = useState('');
  const [grupoGrado, setGrupoGrado] = useState('');
  const [grupoLetra, setGrupoLetra] = useState('A');
  const [grupoJornada, setGrupoJornada] = useState<string>(Jornada.MANANA);
  const [grupoDirector, setGrupoDirector] = useState('');
  const [cargaDocente, setCargaDocente] = useState('');
  const [cargaAsignatura, setCargaAsignatura] = useState('');
  const [cargaGrupo, setCargaGrupo] = useState('');
  const [anioNuevo, setAnioNuevo] = useState(String(new Date().getFullYear()));
  const [anioInicio, setAnioInicio] = useState(`${new Date().getFullYear()}-02-01`);
  const [anioFin, setAnioFin] = useState(`${new Date().getFullYear()}-11-30`);
  const [periodoNumero, setPeriodoNumero] = useState('1');
  const [periodoNombre, setPeriodoNombre] = useState('Período 1');
  const [periodoInicio, setPeriodoInicio] = useState(`${new Date().getFullYear()}-02-01`);
  const [periodoFin, setPeriodoFin] = useState(`${new Date().getFullYear()}-04-30`);
  const [periodoApertura, setPeriodoApertura] = useState(`${new Date().getFullYear()}-02-01`);
  const [periodoCierre, setPeriodoCierre] = useState(`${new Date().getFullYear()}-04-30`);
  const [aulaNombre, setAulaNombre] = useState('');
  const [aulaCapacidad, setAulaCapacidad] = useState('30');

  async function ejecutar(accion: () => Promise<unknown>, mensaje: string): Promise<void> {
    setEnviando(true);
    setFallo(null);
    try {
      await accion();
      setAviso(mensaje);
      await refetch();
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setEnviando(false);
    }
  }

  const sedes = data?.sedes ?? [];
  const grados = data?.grados ?? [];
  const areas = data?.areas ?? [];
  const grupos = data?.grupos ?? [];
  const asignaturas = data?.asignaturas ?? [];
  const docentes = data?.docentes ?? [];
  const cargas = data?.cargas ?? [];
  const aulas = data?.aulas ?? [];

  return (
    <DashboardShell seccion="academico" breadcrumb="Colegio · Académico">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Estructura del año</p>
        <h1>Académico</h1>
        <p>Define áreas, asignaturas, grupos y quién dicta cada carga.</p>
      </section>

      {fallo !== null ? <ErrorBanner titulo="No se pudo guardar" mensaje={fallo} /> : null}
      {aviso !== null ? (
        <p className="aviso-guardado" role="status">
          {aviso}
        </p>
      ) : null}

      {isLoading ? <p className="dash-detalle">Cargando estructura…</p> : null}
      {error !== null ? (
        <ErrorBanner
          titulo="No se pudo cargar Académico"
          mensaje={error instanceof Error ? error.message : 'Revisa la API.'}
        />
      ) : null}

      {data !== undefined && data.anio === null ? (
        <article className="dash-card">
          <h2>Crear año lectivo</h2>
          <p className="dash-detalle">El colegio aún no tiene año. Crea uno y actívalo.</p>
          <div className="mod-grid">
            <TextField id="anio-nuevo" label="Año" value={anioNuevo} onChange={setAnioNuevo} />
            <TextField
              id="anio-inicio"
              label="Inicio (AAAA-MM-DD)"
              value={anioInicio}
              onChange={setAnioInicio}
            />
            <TextField
              id="anio-fin"
              label="Fin (AAAA-MM-DD)"
              value={anioFin}
              onChange={setAnioFin}
            />
          </div>
          <M3Button
            icono="event_available"
            disabled={enviando}
            onClick={() =>
              ejecutar(
                () =>
                  crearAnio({
                    anio: Number(anioNuevo),
                    fechaInicio: anioInicio,
                    fechaFin: anioFin,
                  }),
                'Año lectivo creado. Ahora actívalo.',
              )
            }
          >
            Crear año
          </M3Button>
        </article>
      ) : null}

      {data?.anio !== null && data !== undefined ? (
        <>
          <section className="dash-kpis" aria-label="Resumen académico">
            <article className="dash-kpi">
              <p className="dash-kpi-label">AÑO</p>
              <p className="dash-kpi-valor">{data.anio.anio}</p>
              <p className="dash-kpi-pie">{data.anio.estado}</p>
            </article>
            <article className="dash-kpi">
              <p className="dash-kpi-label">PERÍODOS</p>
              <p className="dash-kpi-valor">{data.periodos.length}</p>
              <p className="dash-kpi-pie">configurados</p>
            </article>
            <article className="dash-kpi">
              <p className="dash-kpi-label">GRUPOS</p>
              <p className="dash-kpi-valor">{grupos.length}</p>
              <p className="dash-kpi-pie">en el año</p>
            </article>
            <article className="dash-kpi">
              <p className="dash-kpi-label">CARGAS</p>
              <p className="dash-kpi-valor">{cargas.length}</p>
              <p className="dash-kpi-pie">docente · asignatura · grupo</p>
            </article>
          </section>

          <article className="dash-card">
            <h2>Períodos</h2>
            <p className="dash-detalle">
              Solo un período puede estar activo para calificar. El cierre se hace desde
              Calificaciones.
            </p>
            <div className="mod-tabla-envoltura">
              <table className="mod-tabla">
                <thead>
                  <tr>
                    <th>Período</th>
                    <th>Inicio</th>
                    <th>Fin</th>
                    <th>Estado</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.periodos.map((periodo) => (
                    <tr key={periodo.id}>
                      <td>{periodo.nombre}</td>
                      <td>{periodo.fechaInicio}</td>
                      <td>{periodo.fechaFin}</td>
                      <td>{periodo.estado}</td>
                      <td>
                        {periodo.estado !== 'ACTIVO' ? (
                          <M3Button
                            variante="text"
                            icono="play_arrow"
                            disabled={enviando}
                            onClick={() =>
                              ejecutar(
                                () => actualizarPeriodo(periodo.id, { estado: 'ACTIVO' }),
                                `${periodo.nombre} activado`,
                              )
                            }
                          >
                            Activar
                          </M3Button>
                        ) : (
                          <span className="dash-detalle">En curso</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details className="mod-form">
              <summary>Nuevo período</summary>
              <div className="mod-grid">
                <TextField
                  id="p-numero"
                  label="Número"
                  value={periodoNumero}
                  onChange={setPeriodoNumero}
                />
                <TextField
                  id="p-nombre"
                  label="Nombre"
                  value={periodoNombre}
                  onChange={setPeriodoNombre}
                />
                <TextField
                  id="p-inicio"
                  label="Inicio (AAAA-MM-DD)"
                  value={periodoInicio}
                  onChange={setPeriodoInicio}
                />
                <TextField
                  id="p-fin"
                  label="Fin (AAAA-MM-DD)"
                  value={periodoFin}
                  onChange={setPeriodoFin}
                />
                <TextField
                  id="p-apertura"
                  label="Apertura notas"
                  value={periodoApertura}
                  onChange={setPeriodoApertura}
                />
                <TextField
                  id="p-cierre"
                  label="Cierre notas"
                  value={periodoCierre}
                  onChange={setPeriodoCierre}
                />
              </div>
              <M3Button
                icono="add"
                disabled={enviando || periodoNombre.trim().length < 3}
                onClick={() =>
                  ejecutar(
                    () =>
                      crearPeriodo({
                        numero: Number(periodoNumero),
                        nombre: periodoNombre.trim(),
                        fechaInicio: periodoInicio,
                        fechaFin: periodoFin,
                        fechaAperturaNotas: periodoApertura,
                        fechaCierreNotas: periodoCierre,
                      }),
                    'Período creado',
                  )
                }
              >
                Crear período
              </M3Button>
            </details>
          </article>

          {data.anio.estado !== 'ACTIVO' ? (
            <article className="dash-card">
              <h2>Activar año</h2>
              <p className="dash-detalle">
                El año {data.anio.anio} está en {data.anio.estado}. Actívalo para crear grupos y
                calificaciones.
              </p>
              <M3Button
                variante="tonal"
                icono="play_arrow"
                disabled={enviando}
                onClick={() =>
                  ejecutar(() => activarAnio(data.anio?.id ?? ''), 'Año lectivo activado')
                }
              >
                Activar {data.anio.anio}
              </M3Button>
            </article>
          ) : null}

          <div className="mod-columnas">
            <article className="dash-card">
              <h2>Áreas y asignaturas</h2>
              <div className="mod-chips">
                {areas.length === 0 ? (
                  <p className="dash-detalle">Sin áreas. Crea la primera abajo.</p>
                ) : (
                  areas.map((area) => (
                    <span key={area.id} className="m3-chip selected">
                      {area.nombre}
                    </span>
                  ))
                )}
              </div>
              <p className="dash-detalle">
                {asignaturas.length} asignaturas · {grados.length} grados
              </p>
              <details className="mod-form">
                <summary>Nueva área</summary>
                <TextField
                  id="area-nombre"
                  label="Nombre del área"
                  value={areaNombre}
                  onChange={setAreaNombre}
                />
                <M3Button
                  icono="add"
                  disabled={enviando || areaNombre.trim().length < 2}
                  onClick={() =>
                    ejecutar(async () => {
                      await crearArea({ nombre: areaNombre.trim(), obligatoria: true });
                      setAreaNombre('');
                    }, 'Área creada')
                  }
                >
                  Crear área
                </M3Button>
              </details>
              <details className="mod-form">
                <summary>Nueva asignatura</summary>
                <SelectField
                  id="asig-area"
                  label="Área"
                  value={asignaturaArea}
                  onChange={setAsignaturaArea}
                  placeholder="Elige un área"
                  opciones={areas.map((area) => ({ valor: area.id, texto: area.nombre }))}
                />
                <SelectField
                  id="asig-grado"
                  label="Grado (opcional)"
                  value={asignaturaGrado}
                  onChange={setAsignaturaGrado}
                  placeholder="Todos los grados"
                  opciones={grados.map((grado) => ({ valor: grado.id, texto: grado.nombre }))}
                />
                <TextField
                  id="asig-nombre"
                  label="Nombre de la asignatura"
                  value={asignaturaNombre}
                  onChange={setAsignaturaNombre}
                />
                <TextField
                  id="asig-intensidad"
                  label="Intensidad horaria"
                  value={intensidad}
                  onChange={setIntensidad}
                />
                <M3Button
                  icono="add"
                  disabled={
                    enviando ||
                    asignaturaArea === '' ||
                    asignaturaNombre.trim().length < 2 ||
                    Number(intensidad) < 1
                  }
                  onClick={() =>
                    ejecutar(async () => {
                      await crearAsignatura({
                        areaId: asignaturaArea,
                        ...(asignaturaGrado !== '' ? { gradoId: asignaturaGrado } : {}),
                        nombre: asignaturaNombre.trim(),
                        intensidadHoraria: Number(intensidad),
                      });
                      setAsignaturaNombre('');
                    }, 'Asignatura creada')
                  }
                >
                  Crear asignatura
                </M3Button>
              </details>
            </article>

            <article className="dash-card">
              <h2>Grupos</h2>
              {grupos.length === 0 ? (
                <p className="dash-detalle">Sin grupos todavía.</p>
              ) : (
                <div className="mod-tabla-envoltura">
                  <table className="mod-tabla">
                    <thead>
                      <tr>
                        <th>Grupo</th>
                        <th>Sede</th>
                        <th>Jornada</th>
                        <th>Director</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {grupos.map((grupo) => (
                        <tr key={grupo.id}>
                          <td>{grupo.nombre}</td>
                          <td>{grupo.sedeNombre}</td>
                          <td>{grupo.jornada}</td>
                          <td>{grupo.directorNombre ?? '—'}</td>
                          <td>
                            <button
                              type="button"
                              className="mod-icono-peligro"
                              aria-label={`Eliminar ${grupo.nombre}`}
                              disabled={enviando}
                              onClick={() =>
                                ejecutar(() => eliminarGrupo(grupo.id), 'Grupo eliminado')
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
              )}
              <details className="mod-form">
                <summary>Nuevo grupo</summary>
                <SelectField
                  id="grupo-sede"
                  label="Sede"
                  value={grupoSede}
                  onChange={setGrupoSede}
                  placeholder="Elige una sede"
                  opciones={sedes.map((sede) => ({ valor: sede.id, texto: sede.nombre }))}
                />
                <SelectField
                  id="grupo-grado"
                  label="Grado"
                  value={grupoGrado}
                  onChange={setGrupoGrado}
                  placeholder="Elige un grado"
                  opciones={grados.map((grado) => ({ valor: grado.id, texto: grado.nombre }))}
                />
                <TextField
                  id="grupo-letra"
                  label="Letra"
                  value={grupoLetra}
                  onChange={setGrupoLetra}
                />
                <SelectField
                  id="grupo-jornada"
                  label="Jornada"
                  value={grupoJornada}
                  onChange={setGrupoJornada}
                  opciones={JORNADAS}
                />
                <SelectField
                  id="grupo-director"
                  label="Director (opcional)"
                  value={grupoDirector}
                  onChange={setGrupoDirector}
                  placeholder="Sin director"
                  opciones={docentes.map((docente) => ({
                    valor: docente.id,
                    texto: docente.nombre,
                  }))}
                />
                <M3Button
                  icono="group_add"
                  disabled={enviando || grupoSede === '' || grupoGrado === ''}
                  onClick={() =>
                    ejecutar(async () => {
                      await crearGrupo({
                        sedeId: grupoSede,
                        gradoId: grupoGrado,
                        letra: grupoLetra.trim().toUpperCase(),
                        jornada: grupoJornada as Jornada,
                        ...(grupoDirector !== '' ? { directorGrupoId: grupoDirector } : {}),
                      });
                      setGrupoLetra('A');
                    }, 'Grupo creado')
                  }
                >
                  Crear grupo
                </M3Button>
              </details>
            </article>
          </div>

          <article className="dash-card">
            <h2>Aulas</h2>
            <p className="dash-detalle">Espacios físicos que luego se asignan en Horarios.</p>
            {aulas.length === 0 ? (
              <p className="dash-detalle">Aún no hay aulas.</p>
            ) : (
              <div className="mod-tabla-envoltura">
                <table className="mod-tabla">
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Capacidad</th>
                      <th>Activa</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {aulas.map((aula) => (
                      <tr key={aula.id}>
                        <td>{aula.nombre}</td>
                        <td>{aula.capacidad ?? '—'}</td>
                        <td>{aula.activa ? 'Sí' : 'No'}</td>
                        <td>
                          <button
                            type="button"
                            className="mod-icono-peligro"
                            aria-label={`Eliminar ${aula.nombre}`}
                            disabled={enviando}
                            onClick={() => ejecutar(() => eliminarAula(aula.id), 'Aula eliminada')}
                          >
                            <span className="material-symbols-outlined">delete</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <details className="mod-form">
              <summary>Nueva aula</summary>
              <div className="mod-grid">
                <TextField
                  id="aula-nombre"
                  label="Nombre"
                  value={aulaNombre}
                  onChange={setAulaNombre}
                />
                <TextField
                  id="aula-capacidad"
                  label="Capacidad"
                  value={aulaCapacidad}
                  onChange={setAulaCapacidad}
                />
              </div>
              <M3Button
                icono="add"
                disabled={enviando || aulaNombre.trim() === ''}
                onClick={() =>
                  ejecutar(async () => {
                    await crearAula({
                      nombre: aulaNombre.trim(),
                      capacidad: Number(aulaCapacidad),
                    });
                    setAulaNombre('');
                  }, 'Aula creada')
                }
              >
                Crear aula
              </M3Button>
            </details>
          </article>

          <article className="dash-card">
            <h2>Cargas académicas</h2>
            <p className="dash-detalle">
              Una carga une docente, asignatura y grupo. Sin carga no hay planilla de notas.
            </p>
            {cargas.length === 0 ? (
              <p className="dash-detalle">Todavía no hay cargas.</p>
            ) : (
              <div className="mod-tabla-envoltura">
                <table className="mod-tabla">
                  <thead>
                    <tr>
                      <th>Docente</th>
                      <th>Asignatura</th>
                      <th>Grupo</th>
                      <th>Área</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {cargas.map((carga) => (
                      <tr key={carga.id}>
                        <td>{carga.docenteNombre}</td>
                        <td>{carga.asignaturaNombre}</td>
                        <td>{carga.grupoNombre}</td>
                        <td>{carga.areaNombre}</td>
                        <td>
                          <button
                            type="button"
                            className="mod-icono-peligro"
                            aria-label={`Eliminar carga de ${carga.asignaturaNombre}`}
                            disabled={enviando}
                            onClick={() =>
                              ejecutar(() => eliminarCarga(carga.id), 'Carga eliminada')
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
            )}
            <details className="mod-form">
              <summary>Nueva carga</summary>
              <SelectField
                id="carga-docente"
                label="Docente"
                value={cargaDocente}
                onChange={setCargaDocente}
                placeholder="Elige un docente"
                opciones={docentes.map((docente) => ({ valor: docente.id, texto: docente.nombre }))}
              />
              <SelectField
                id="carga-asignatura"
                label="Asignatura"
                value={cargaAsignatura}
                onChange={setCargaAsignatura}
                placeholder="Elige una asignatura"
                opciones={asignaturas.map((asignatura) => ({
                  valor: asignatura.id,
                  texto: asignatura.nombre,
                }))}
              />
              <SelectField
                id="carga-grupo"
                label="Grupo"
                value={cargaGrupo}
                onChange={setCargaGrupo}
                placeholder="Elige un grupo"
                opciones={grupos.map((grupo) => ({ valor: grupo.id, texto: grupo.nombre }))}
              />
              <M3Button
                icono="assignment_ind"
                disabled={
                  enviando || cargaDocente === '' || cargaAsignatura === '' || cargaGrupo === ''
                }
                onClick={() =>
                  ejecutar(async () => {
                    await crearCarga({
                      docenteId: cargaDocente,
                      asignaturaId: cargaAsignatura,
                      grupoId: cargaGrupo,
                    });
                  }, 'Carga creada')
                }
              >
                Asignar carga
              </M3Button>
            </details>
          </article>
        </>
      ) : null}
    </DashboardShell>
  );
}
