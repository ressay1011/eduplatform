'use client';

/** Modal público de verificación de certificados, abierto desde el pie del login. */
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import {
  CODIGO_VERIFICACION_LARGO,
  esCodigoVerificacionValido,
  type CertificadoVerificacion,
} from '@eduplatform/types';
import { CertificadoVerificacionDatos } from '@/components/CertificadoVerificacionDatos';
import { LoginModal } from '@/components/login/LoginModal';
import { LoginModalExito } from '@/components/login/LoginModalExito';
import { M3Button } from '@/components/M3Button';
import { TextField } from '@/components/TextField';
import { Toast } from '@/components/Toast';
import { ApiError } from '@/lib/api';
import { verificarCertificado } from '@/lib/academico';

interface VerificarCertificadoModalProps {
  onCerrar: () => void;
}

type Estado = 'inicial' | 'cargando' | 'resultado' | 'error';

export function VerificarCertificadoModal({ onCerrar }: VerificarCertificadoModalProps) {
  const resultadoRef = useRef<HTMLDivElement>(null);
  const [codigo, setCodigo] = useState('');
  const [estado, setEstado] = useState<Estado>('inicial');
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [resultado, setResultado] = useState<CertificadoVerificacion | null>(null);

  useEffect(() => {
    if (estado === 'resultado') resultadoRef.current?.focus();
  }, [estado]);

  const enviar = async (evento: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    evento.preventDefault();
    const limpio = codigo.trim();
    setAviso(null);
    if (limpio === '') {
      setError('Escribe el código.');
      return;
    }
    // Un código truncado o pegado con espacios no llega a la red: antes
    // producía un 404 en la consola por cada errata.
    if (!esCodigoVerificacionValido(limpio)) {
      setError(`Revisa el código: debe tener ${CODIGO_VERIFICACION_LARGO} caracteres.`);
      return;
    }

    setError(null);
    setEstado('cargando');
    try {
      const datos = await verificarCertificado(limpio);
      setResultado(datos);
      setEstado('resultado');
    } catch (err) {
      setResultado(null);
      setEstado('error');
      // El 404 (y un 400 de formato) son del código. Un 429, un fallo de red o
      // un 5xx no: pintarlos bajo el campo haría creer que el código está mal.
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) {
        setError(err.status === 404 ? 'Código no encontrado.' : err.message);
        return;
      }
      setError(null);
      setAviso(
        err instanceof Error && err.message.trim() !== ''
          ? err.message
          : 'No pudimos verificar el código. Intenta de nuevo.',
      );
    }
  };

  const volverAEmpezar = (): void => {
    setCodigo('');
    setResultado(null);
    setError(null);
    setAviso(null);
    setEstado('inicial');
  };

  return (
    <LoginModal
      titulo="Verificar un certificado"
      icono="verified"
      focoInicial="primer-campo"
      onCerrar={onCerrar}
    >
      {estado === 'resultado' && resultado !== null ? (
        <div className="login-modal-resultado">
          <LoginModalExito
            panelRef={resultadoRef}
            icono={resultado.valido ? 'verified' : 'block'}
            titulo={resultado.valido ? 'Certificado válido' : 'Certificado anulado'}
            tono={resultado.valido ? 'exito' : 'error'}
            texto={
              resultado.fechaAnulacion === null
                ? undefined
                : `Anulado el ${new Date(resultado.fechaAnulacion).toLocaleString('es-CO')} — ya no es válido.`
            }
          />
          <CertificadoVerificacionDatos
            datos={resultado}
            className="login-modal-datos"
            usarColegioCorto
          />
          <M3Button
            type="button"
            variante="outlined"
            grande
            className="full-width"
            onClick={volverAEmpezar}
          >
            Verificar otro
          </M3Button>
        </div>
      ) : (
        <form
          className="login-modal-form login-modal-form--certificado"
          onSubmit={enviar}
          noValidate
        >
          <TextField
            id="codigo-certificado"
            label="Código de verificación"
            value={codigo}
            onChange={(valor) => {
              setCodigo(valor);
              setError(null);
              setAviso(null);
              if (estado === 'error') setEstado('inicial');
            }}
            error={error}
            ayuda="Impreso o compartido con el certificado."
            maxLength={CODIGO_VERIFICACION_LARGO}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={estado === 'cargando'}
          />
          {aviso !== null ? (
            <Toast mensaje={aviso} tono="error" duracion={6000} onCerrar={() => setAviso(null)} />
          ) : null}
          <M3Button
            type="submit"
            grande
            className="full-width"
            icono="arrow_forward"
            iconoAlFinal
            disabled={estado === 'cargando'}
          >
            {estado === 'cargando' ? 'Verificando…' : 'Verificar'}
          </M3Button>
        </form>
      )}
    </LoginModal>
  );
}
