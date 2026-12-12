'use client';

/** Documentos — plantillas, emisión e historial de certificados. */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TipoCertificado, type CertificadoEmitido } from '@eduplatform/types';
import { DashboardShell } from '@/components/DashboardShell';
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { SelectField } from '@/components/SelectField';
import { TextField } from '@/components/TextField';
import { useSesion } from '@/hooks/useSesion';
import { listarEstudiantes } from '@/lib/api';
import {
  anularCertificado,
  crearPlantilla,
  emitirCertificado,
  getPlantillas,
  listarCertificados,
} from '@/lib/academico';

const TIPOS = [
  { valor: TipoCertificado.MATRICULA, texto: 'Matrícula' },
  { valor: TipoCertificado.ESTUDIO, texto: 'Estudio' },
  { valor: TipoCertificado.PROMOCION, texto: 'Promoción' },
  { valor: TipoCertificado.CONSTANCIA, texto: 'Constancia' },
  { valor: TipoCertificado.BOLETIN, texto: 'Boletín' },
];

export default function DocumentosPage() {
  const plantillas = useQuery({
    queryKey: ['documentos', 'plantillas'],
    queryFn: getPlantillas,
    staleTime: 30_000,
  });
  const historial = useQuery({
    queryKey: ['documentos', 'historial'],
    queryFn: () => listarCertificados(),
    staleTime: 15_000,
  });
  const estudiantes = useQuery({
    queryKey: ['personas', 'estudiantes', 'documentos'],
    queryFn: () => listarEstudiantes({ limit: 100 }),
    staleTime: 60_000,
  });
  const [plantillaId, setPlantillaId] = useState('');
  const [estudianteId, setEstudianteId] = useState('');
  const [tipo, setTipo] = useState<string>(TipoCertificado.ESTUDIO);
  const [nombrePlantilla, setNombrePlantilla] = useState('');
  const [html, setHtml] = useState('<h1>Constancia de estudio</h1><p>{{estudiante}}</p>');
  const [fallo, setFallo] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [folio, setFolio] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [porAnular, setPorAnular] = useState<CertificadoEmitido | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [anulando, setAnulando] = useState(false);
  const sesion = useSesion();
  const puedeAnular =
    sesion.data?.tipo === 'colegio' &&
    (sesion.data.esAdmin || sesion.data.permisos.includes('documentos.anular'));

  async function ejecutar(accion: () => Promise<unknown>, mensaje: string): Promise<void> {
    setEnviando(true);
    setFallo(null);
    try {
      await accion();
      setAviso(mensaje);
      await Promise.all([plantillas.refetch(), historial.refetch()]);
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo guardar');
    } finally {
      setEnviando(false);
    }
  }

  async function confirmarAnulacion(): Promise<void> {
    const certificado = porAnular;
    const motivo = motivoAnulacion.trim();
    if (certificado === null || motivo.length < 5) return;
    setAnulando(true);
    setFallo(null);
    try {
      await anularCertificado(certificado.id, motivo);
      setAviso(`Certificado ${certificado.consecutivo} anulado`);
      setPorAnular(null);
      setMotivoAnulacion('');
      await historial.refetch();
    } catch (err) {
      setFallo(err instanceof Error ? err.message : 'No se pudo anular el certificado');
    } finally {
      setAnulando(false);
    }
  }

  return (
    <DashboardShell seccion="documentos" breadcrumb="Colegio · Documentos">
      <section className="dash-saludo">
        <p className="dash-eyebrow">Secretaría académica</p>
        <h1>Documentos</h1>
        <p>Emite certificados con código de verificación y consulta el historial del colegio.</p>
      </section>

      {fallo !== null ? <ErrorBanner titulo="No se pudo guardar" mensaje={fallo} /> : null}
      {aviso !== null ? <p className="aviso-guardado">{aviso}</p> : null}
      {codigo !== null ? (
        <article className="dash-card">
          <h2>Certificado emitido</h2>
          <p className="dash-detalle">
            Código de verificación: <strong>{codigo}</strong>
          </p>
          {folio !== null ? <p className="dash-detalle">Folio: {folio}</p> : null}
          <a className="mod-enlace" href={`/verificar/${encodeURIComponent(codigo)}`}>
            Abrir página pública de verificación
          </a>
        </article>
      ) : null}

      <div className="mod-columnas">
        <article className="dash-card">
          <h2>Emitir certificado</h2>
          <SelectField
            id="doc-plantilla"
            label="Plantilla"
            value={plantillaId}
            onChange={setPlantillaId}
            placeholder="Elige una plantilla"
            opciones={(plantillas.data ?? []).map((plantilla) => ({
              valor: plantilla.id,
              texto: `${plantilla.nombre} (${plantilla.tipo})`,
            }))}
          />
          <SelectField
            id="doc-estudiante"
            label="Estudiante"
            value={estudianteId}
            onChange={setEstudianteId}
            placeholder="Elige un estudiante"
            opciones={(estudiantes.data?.items ?? []).map((estudiante) => ({
              valor: estudiante.id,
              texto: `${estudiante.apellidos}, ${estudiante.nombres}`,
            }))}
          />
          <M3Button
            icono="verified"
            disabled={enviando || plantillaId === '' || estudianteId === ''}
            onClick={() =>
              ejecutar(async () => {
                const resultado = await emitirCertificado({
                  plantillaId,
                  estudianteId,
                });
                setCodigo(resultado.codigoVerificacion);
                setFolio(resultado.consecutivo);
              }, 'Certificado emitido')
            }
          >
            Emitir certificado
          </M3Button>
          {plantillas.data !== undefined && plantillas.data.length === 0 ? (
            <p className="dash-detalle">No hay plantillas activas. Crea una para poder emitir.</p>
          ) : null}
        </article>

        <article className="dash-card">
          <h2>Nueva plantilla</h2>
          <SelectField
            id="plant-tipo"
            label="Tipo"
            value={tipo}
            onChange={setTipo}
            opciones={TIPOS}
          />
          <TextField
            id="plant-nombre"
            label="Nombre"
            value={nombrePlantilla}
            onChange={setNombrePlantilla}
          />
          <label className="m3-select-label" htmlFor="plant-html">
            HTML (variables: {'{{estudiante}}'}, {'{{colegio}}'})
          </label>
          <textarea
            id="plant-html"
            className="mod-textarea"
            value={html}
            onChange={(evento) => setHtml(evento.target.value)}
            rows={7}
          />
          <M3Button
            variante="tonal"
            icono="add"
            disabled={enviando || nombrePlantilla.trim().length < 3 || html.trim().length < 20}
            onClick={() =>
              ejecutar(
                () =>
                  crearPlantilla({
                    tipo: tipo as TipoCertificado,
                    nombre: nombrePlantilla.trim(),
                    contenidoHtml: html,
                  }),
                'Plantilla creada',
              )
            }
          >
            Crear plantilla
          </M3Button>
        </article>
      </div>

      <article className="dash-card">
        <h2>Historial</h2>
        {porAnular !== null ? (
          <section className="doc-anular" aria-labelledby="doc-anular-titulo">
            <h3 id="doc-anular-titulo">Anular certificado {porAnular.consecutivo}</h3>
            <p className="dash-detalle">
              {porAnular.estudianteNombre} · {porAnular.nombrePlantilla}. La anulación es
              irreversible: el certificado dejará de ser válido en la verificación pública.
            </p>
            <TextField
              id="doc-anular-motivo"
              label="Motivo"
              value={motivoAnulacion}
              onChange={setMotivoAnulacion}
              autoFocus
              maxLength={300}
              ayuda="Queda en la auditoría del colegio."
            />
            <div className="doc-anular-acciones">
              <M3Button
                variante="tonal"
                icono="block"
                disabled={anulando || motivoAnulacion.trim().length < 5}
                onClick={() => void confirmarAnulacion()}
              >
                {anulando ? 'Anulando…' : 'Anular certificado'}
              </M3Button>
              <M3Button
                variante="text"
                disabled={anulando}
                onClick={() => {
                  setPorAnular(null);
                  setMotivoAnulacion('');
                }}
              >
                Cancelar
              </M3Button>
            </div>
          </section>
        ) : null}
        {historial.isLoading ? <p className="dash-detalle">Cargando historial…</p> : null}
        {historial.data !== undefined && historial.data.length === 0 ? (
          <p className="dash-detalle">Todavía no se han emitido certificados.</p>
        ) : null}
        {historial.data !== undefined && historial.data.length > 0 ? (
          <div className="mod-tabla-envoltura">
            <table className="mod-tabla">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Estudiante</th>
                  <th>Plantilla</th>
                  <th>Código</th>
                  <th>Consecutivo</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {historial.data.map((fila) => (
                  <tr key={fila.id}>
                    <td>{new Date(fila.fechaGeneracion).toLocaleDateString('es-CO')}</td>
                    <td>{fila.estudianteNombre}</td>
                    <td>{fila.nombrePlantilla}</td>
                    <td>
                      <a
                        className="mod-enlace"
                        href={`/verificar/${encodeURIComponent(fila.codigoVerificacion)}`}
                      >
                        {fila.codigoVerificacion}
                      </a>
                    </td>
                    <td>{fila.consecutivo}</td>
                    <td>
                      <span
                        className={`m3-chip${fila.estado === 'VIGENTE' ? ' selected' : ' chip-anulado'}`}
                      >
                        {fila.estado === 'VIGENTE' ? 'Vigente' : 'Anulado'}
                      </span>
                    </td>
                    <td>
                      {fila.estado === 'VIGENTE' && puedeAnular ? (
                        <button
                          type="button"
                          className="doc-anular-btn"
                          aria-label={`Anular certificado ${fila.consecutivo}`}
                          onClick={() => {
                            setPorAnular(fila);
                            setMotivoAnulacion('');
                            setFallo(null);
                          }}
                        >
                          Anular
                        </button>
                      ) : (
                        <span className="dash-detalle">—</span>
                      )}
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
