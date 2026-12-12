'use client';

/**
 * Solicitudes de acceso de /dashboard/usuarios.
 *
 * El enlace se envía por correo cuando la cuenta tiene uno; si no, el admin
 * genera el enlace y lo entrega por un canal seguro. Nunca hay temporal.
 */
import { ErrorBanner } from '@/components/ErrorBanner';
import { M3Button } from '@/components/M3Button';
import { PantallaEnlaceRecuperacion } from '@/components/usuarios/PantallaEnlaceRecuperacion';
import { useSesion } from '@/hooks/useSesion';
import {
  useDescartarSolicitud,
  useRestablecerSolicitud,
  useSolicitudesRecuperacion,
} from '@/hooks/useRecuperacion';
import { ApiError } from '@/lib/api';
import { inicialesDe } from '@/lib/iniciales';

function solicitudAtendida(datos: { emailContacto: string | null }): string {
  return datos.emailContacto ?? 'la persona';
}

export function SolicitudesRecuperacion() {
  const { data: sesion } = useSesion();
  const esAdmin = sesion !== undefined && sesion.tipo === 'colegio' && sesion.esAdmin;
  const consulta = useSolicitudesRecuperacion(esAdmin);
  const restablecer = useRestablecerSolicitud();
  const descartar = useDescartarSolicitud();

  if (!esAdmin) return null;

  if (consulta.isLoading) {
    return (
      <section id="solicitudes" className="solicitudes-recuperacion" aria-label="Solicitudes">
        <p className="m3-body-small">Cargando solicitudes…</p>
      </section>
    );
  }

  if (consulta.isError) {
    return (
      <section id="solicitudes" className="solicitudes-recuperacion" aria-label="Solicitudes">
        <ErrorBanner
          titulo="No pudimos cargar las solicitudes"
          mensaje={
            consulta.error instanceof Error
              ? consulta.error.message
              : 'Intenta de nuevo en unos segundos.'
          }
        />
      </section>
    );
  }

  const solicitudes = consulta.data ?? [];
  const enlaceRecuperacion =
    restablecer.data !== undefined ? (
      <PantallaEnlaceRecuperacion
        enlace={restablecer.data.enlace}
        enviado={restablecer.data.enviado}
        emailContacto={restablecer.data.emailContacto}
        titulo="Enlace de recuperación"
        descripcion={`Enlace para ${solicitudAtendida(restablecer.data)}. Sus sesiones anteriores se cerrarán al usarlo.`}
        textoBoton="Entendido"
        onContinuar={() => restablecer.reset()}
      />
    ) : null;

  // La tarjeta del enlace sobrevive a la desaparición de la lista: si no,
  // al atender la última solicitud el admin perdería el enlace recién
  // generado.
  if (solicitudes.length === 0) {
    return enlaceRecuperacion === null ? null : (
      <section id="solicitudes" className="solicitudes-recuperacion" aria-label="Solicitudes">
        {enlaceRecuperacion}
      </section>
    );
  }

  const errorMutacion = restablecer.error ?? descartar.error;
  const mensajeError =
    errorMutacion instanceof ApiError
      ? errorMutacion.message
      : errorMutacion instanceof Error
        ? errorMutacion.message
        : null;

  return (
    <section
      id="solicitudes"
      className="solicitudes-recuperacion"
      aria-labelledby="solicitudes-titulo"
    >
      <div className="solicitudes-cab">
        <div>
          <h2 id="solicitudes-titulo" className="m3-title-medium">
            Solicitudes de acceso
          </h2>
          <p className="m3-body-small">
            {solicitudes.length === 1
              ? '1 persona pidió restablecer su contraseña desde el login.'
              : `${solicitudes.length} personas pidieron restablecer su contraseña desde el login.`}
          </p>
          <p className="m3-body-small solicitudes-nota">
            Si la cuenta tiene correo, el enlace ya salió; si no, verifica la identidad antes de
            entregarlo.
          </p>
        </div>
        <span className="m3-chip small" aria-label={`${solicitudes.length} pendientes`}>
          <span className="m3-label-medium">{solicitudes.length} pendientes</span>
        </span>
      </div>

      {mensajeError !== null ? (
        <ErrorBanner titulo="No se pudo completar la acción" mensaje={mensajeError} />
      ) : null}

      {enlaceRecuperacion}

      <div className="usuarios-lista">
        {solicitudes.map((solicitud) => (
          <div key={solicitud.id} className="solicitud-row">
            <div className="avatar-circle" aria-hidden="true">
              {inicialesDe(`${solicitud.nombres} ${solicitud.apellidos}`)}
            </div>
            <div className="usuario-info">
              <p className="m3-title-small" style={{ margin: 0 }}>
                {solicitud.nombres} {solicitud.apellidos}
              </p>
              <p className="m3-body-small usuario-email" style={{ margin: 0 }}>
                {solicitud.usuario}
              </p>
              <p className="m3-body-small" style={{ margin: '2px 0 0' }}>
                Solicitada el {new Date(solicitud.creadaEn).toLocaleString('es-CO')}
              </p>
            </div>
            <div className="solicitud-acciones">
              <M3Button
                type="button"
                variante="tonal"
                icono="lock_reset"
                disabled={restablecer.isPending || descartar.isPending}
                onClick={() =>
                  void restablecer.mutateAsync(solicitud.id).catch(() => {
                    // El error se pinta desde la mutación; no hay que duplicarlo.
                  })
                }
              >
                {restablecer.isPending ? 'Generando…' : 'Generar enlace'}
              </M3Button>
              <M3Button
                type="button"
                variante="text"
                disabled={restablecer.isPending || descartar.isPending}
                onClick={() => {
                  if (!window.confirm('¿Descartar esta solicitud sin cambiar la contraseña?')) {
                    return;
                  }
                  void descartar.mutateAsync(solicitud.id).catch(() => {
                    // Igual que arriba: el error se muestra en el banner.
                  });
                }}
              >
                Descartar
              </M3Button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
