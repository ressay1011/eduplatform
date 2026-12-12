import type { CertificadoVerificacion } from '@eduplatform/types';

interface CertificadoVerificacionDatosProps {
  datos: CertificadoVerificacion;
  /** Permite que el login use su propio grid sin duplicar el marcado. */
  className?: string;
  /** El modal usa el nombre corto; la página pública, el oficial. */
  usarColegioCorto?: boolean;
}

/** Etiquetas de cara al público; el tipo interno no se muestra en crudo. */
const ETIQUETAS_TIPO: Record<CertificadoVerificacion['tipo'], string> = {
  MATRICULA: 'Constancia de matrícula',
  ESTUDIO: 'Certificado de estudios',
  PROMOCION: 'Certificado de promoción',
  CONSTANCIA: 'Constancia',
  BOLETIN: 'Boletín',
};

/** Datos comunes del certificado para la página pública y el modal del login. */
export function CertificadoVerificacionDatos({
  datos,
  className = 'verificar-datos',
  usarColegioCorto = false,
}: CertificadoVerificacionDatosProps) {
  // Un certificado anulado no expone datos del estudiante en el ámbito público.
  const estudiante = 'estudiante' in datos ? datos.estudiante : null;
  const documento = 'documento' in datos ? datos.documento : null;

  return (
    <dl className={className}>
      <div>
        <dt>Colegio</dt>
        <dd>{usarColegioCorto ? datos.colegioCorto : datos.colegio}</dd>
      </div>
      {estudiante !== null ? (
        <div>
          <dt>Estudiante</dt>
          <dd>{estudiante}</dd>
        </div>
      ) : null}
      {documento !== null ? (
        <div>
          <dt>Documento</dt>
          <dd>{documento}</dd>
        </div>
      ) : null}
      <div>
        <dt>Tipo</dt>
        <dd>{ETIQUETAS_TIPO[datos.tipo]}</dd>
      </div>
      <div>
        <dt>Consecutivo</dt>
        <dd>{datos.consecutivo}</dd>
      </div>
      <div>
        <dt>Expedido</dt>
        <dd>{new Date(datos.fechaGeneracion).toLocaleString('es-CO')}</dd>
      </div>
    </dl>
  );
}
