'use client';

/**
 * Consola de plataforma (SUPER_ADMIN) — tabla operativa: cada fila muestra
 * colegio, admin y estado; las acciones se despliegan en la propia fila. Sin
 * drawer. Solo toca el nivel plataforma: colegios, su admin y la baja con 30
 * días de gracia. No lee personas, estudiantes ni matrículas.
 *
 * La puerta de sesión es la misma que la del resto: `useSesion()`. Un colegio
 * vuelve a `/dashboard`; una contraseña temporal va a `/cambiar-password`; solo
 * una sesión de plataforma con la contraseña cambiada entra aquí.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import NextImage from 'next/image';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  REQUISITOS_PASSWORD,
  cumplePoliticaPassword,
  type ColegioCreadoPlataforma,
  type ColegioPlataforma,
  type SolicitudRecuperacionAdminPlataforma,
} from '@eduplatform/types';
import { Toast } from '@/components/Toast';
import { SESION_KEY, useSesion } from '@/hooks/useSesion';
import { inicialesVisible, nombreVisible } from '@/lib/nombre';
import { bannerBajaRevisado, marcarBannerBajaRevisado } from '@/lib/plataforma-banner';
import {
  ApiError,
  actualizarPerfilPlataforma,
  cambiarEstadoColegio,
  cambiarPassword,
  cerrarSesion,
  crearColegioPlataforma,
  desbloquearAdminPlataforma,
  exportarDatosColegio,
  listarColegiosPlataforma,
  listarRecuperacionesAdminPlataforma,
  resetPasswordAdminPlataforma,
  restablecerRecuperacionAdminPlataforma,
  restaurarColegio,
  solicitarBajaColegio,
} from '@/lib/api';
import './plataforma.css';

type Filtro = 'todos' | 'activo' | 'suspendido' | 'baja';
type Aviso = { mensaje: string; tono: 'error' | 'exito' };
type ModalState =
  | { tipo: 'crear' }
  | { tipo: 'baja'; colegio: ColegioPlataforma }
  | { tipo: 'inicial'; usuario: string; password: string; colegio?: string }
  | {
      tipo: 'enlace';
      usuario: string;
      enlace: string;
      enviado: boolean;
      emailContacto: string | null;
      colegio?: string;
    }
  | {
      tipo: 'confirmar';
      titulo: string;
      mensaje: string;
      etiqueta: string;
      accion: 'suspender' | 'activar';
      colegio: ColegioPlataforma;
    };

const ESTADO_INFO: Record<ColegioPlataforma['estado'], { label: string; clase: string }> = {
  ACTIVO: { label: 'Activo', clase: '' },
  SUSPENDIDO: { label: 'Suspendido', clase: 'suspendido' },
  PENDIENTE_ELIMINACION: { label: 'En baja', clase: 'baja' },
};

const FILTROS: Array<{ id: Filtro; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'activo', label: 'Activos' },
  { id: 'suspendido', label: 'Suspendidos' },
  { id: 'baja', label: 'En baja' },
];

function estadoInfo(estado: ColegioPlataforma['estado']) {
  return ESTADO_INFO[estado];
}

function plural(n: number, singular: string, plural_: string): string {
  return `${n} ${n === 1 ? singular : plural_}`;
}

function adminNombre(colegio: ColegioPlataforma): string {
  const admin = colegio.admin;
  if (admin === null) return 'Sin admin';
  return nombreVisible({
    usuario: admin.usuario,
    nombres: admin.nombres,
    apellidos: admin.apellidos,
  });
}

function diasRestantes(purgaEn: string | null): number | null {
  if (purgaEn === null) return null;
  const ms = new Date(purgaEn).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

function fechaCorta(iso: string | null): string {
  if (iso === null) return '—';
  return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' }).format(new Date(iso));
}

function fechaHora(iso: string | null): string {
  if (iso === null) return 'Nunca';
  return new Intl.DateTimeFormat('es-CO', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function fechaArchivo(): string {
  return new Date().toISOString().slice(0, 10);
}

function descargar(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(url);
}

/** Velo + caja común de todos los diálogos. */
function Modal({
  id = 'plat-modal',
  titulo,
  subtitulo,
  icono,
  peligro = false,
  onClose,
  children,
  footer,
}: {
  id?: string;
  titulo: string;
  subtitulo?: string;
  icono: string;
  peligro?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const focoAnterior = useRef<HTMLElement | null>(
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const cerrarRef = useRef(onClose);

  useEffect(() => {
    cerrarRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const anterior = focoAnterior.current;
    const alTeclear = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') cerrarRef.current();
    };
    window.addEventListener('keydown', alTeclear);
    return () => {
      window.removeEventListener('keydown', alTeclear);
      anterior?.focus();
    };
  }, []);

  return (
    <div
      className="plat-modal-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="plat-modal" role="dialog" aria-modal="true" aria-labelledby={`${id}-titulo`}>
        <div className="plat-modal-head">
          <div className={`plat-modal-icon${peligro ? ' peligro' : ''}`}>
            <span className="material-symbols-outlined" aria-hidden="true">
              {icono}
            </span>
          </div>
          <div>
            <h2 id={`${id}-titulo`}>{titulo}</h2>
            {subtitulo !== undefined ? <p>{subtitulo}</p> : null}
          </div>
          <button
            type="button"
            className="plat-icon-btn plat-modal-close"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              close
            </span>
          </button>
        </div>
        {children}
        <div className="plat-modal-foot">{footer}</div>
      </div>
    </div>
  );
}

interface PlataformaPerfil {
  id: string;
  usuario: string;
  email: string;
  nombreCompleto: string;
  fotoUrl: string | null;
}

const MAX_FOTO_BYTES = 2 * 1024 * 1024;
const MAX_FOTO_DATA_URL = 900_000;

function leerArchivoComoDataUrl(archivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => {
      if (typeof lector.result === 'string') resolve(lector.result);
      else reject(new Error('No se pudo leer la foto.'));
    };
    lector.onerror = () => reject(new Error('No se pudo leer la foto.'));
    lector.readAsDataURL(archivo);
  });
}

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const imagen = new Image();
    imagen.onload = () => resolve(imagen);
    imagen.onerror = () => reject(new Error('La foto no se pudo abrir.'));
    imagen.src = src;
  });
}

/**
 * Prepara la foto en el navegador: limita a 512 px y recomprime a JPEG para
 * que el data URL quepa en el cuerpo JSON de 1 MB del API. El servidor vuelve
 * a validar MIME y firma; esto es solo la primera barrera y la optimización.
 */
async function prepararFotoPerfil(archivo: File): Promise<string> {
  const tipos = ['image/jpeg', 'image/png', 'image/webp'];
  if (!tipos.includes(archivo.type)) {
    throw new Error('La foto debe ser JPG, PNG o WebP.');
  }
  if (archivo.size > MAX_FOTO_BYTES) {
    throw new Error('La foto debe pesar máximo 2 MB.');
  }
  const original = await leerArchivoComoDataUrl(archivo);
  const imagen = await cargarImagen(original);
  for (const [lado, calidad] of [
    [512, 0.82],
    [384, 0.68],
  ] as const) {
    const escala = Math.min(1, lado / Math.max(imagen.width, imagen.height));
    const ancho = Math.max(1, Math.round(imagen.width * escala));
    const alto = Math.max(1, Math.round(imagen.height * escala));
    const canvas = document.createElement('canvas');
    canvas.width = ancho;
    canvas.height = alto;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('No se pudo preparar la foto.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(imagen, 0, 0, ancho, alto);
    const dataUrl = canvas.toDataURL('image/jpeg', calidad);
    if (dataUrl.length <= MAX_FOTO_DATA_URL) return dataUrl;
  }
  throw new Error('La foto es demasiado pesada; elige una más pequeña.');
}

function ModalPerfil({
  usuario,
  onClose,
  onGuardado,
  onCambiarPassword,
}: {
  usuario: PlataformaPerfil;
  onClose: () => void;
  onGuardado: (perfil: PlataformaPerfil) => void;
  onCambiarPassword: () => void;
}) {
  const [nombreCompleto, setNombreCompleto] = useState(usuario.nombreCompleto);
  const [email, setEmail] = useState(usuario.email);
  const [foto, setFoto] = useState<string | null>(usuario.fotoUrl);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [preparandoFoto, setPreparandoFoto] = useState(false);
  const nombreRef = useRef<HTMLInputElement>(null);
  const fotoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nombreRef.current?.focus();
  }, []);

  const onFoto = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (archivo === undefined) return;
    setError(null);
    setPreparandoFoto(true);
    try {
      setFoto(await prepararFotoPerfil(archivo));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo preparar la foto.');
    } finally {
      setPreparandoFoto(false);
    }
  };

  const guardar = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (nombreCompleto.trim() === '' || email.trim() === '') {
      setError('Escribe tu nombre y tu correo.');
      return;
    }
    setError(null);
    setGuardando(true);
    try {
      const actualizado = await actualizarPerfilPlataforma({
        nombreCompleto: nombreCompleto.trim(),
        email: email.trim(),
        ...(foto !== usuario.fotoUrl ? { fotoDataUrl: foto } : {}),
      });
      onGuardado({ ...usuario, ...actualizado });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo guardar el perfil.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      id="plat-perfil"
      titulo="Mi perfil"
      subtitulo="Actualiza tus datos de contacto."
      icono="account_circle"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="plat-btn text" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form="plat-perfil-form"
            className="plat-btn filled"
            disabled={guardando || preparandoFoto}
          >
            {guardando ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </>
      }
    >
      <form className="plat-modal-body" id="plat-perfil-form" onSubmit={(e) => void guardar(e)}>
        {error !== null ? <div className="plat-error">{error}</div> : null}
        <div className="plat-perfil-foto">
          <span
            className={`plat-perfil-avatar${foto !== null ? ' con-foto' : ''}`}
            style={foto !== null ? { backgroundImage: `url("${foto}")` } : undefined}
            aria-hidden="true"
          >
            {foto === null
              ? inicialesVisible({ usuario: usuario.usuario, nombres: nombreCompleto })
              : null}
          </span>
          <div className="plat-perfil-foto-copy">
            <strong>Foto de perfil</strong>
            <small>JPG, PNG o WebP · máximo 2 MB.</small>
            <div className="plat-perfil-foto-acciones">
              <button
                type="button"
                className="plat-btn tonal small"
                onClick={() => fotoInputRef.current?.click()}
                disabled={preparandoFoto}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  upload
                </span>
                {preparandoFoto ? 'Preparando…' : foto === null ? 'Subir foto' : 'Cambiar foto'}
              </button>
              <input
                ref={fotoInputRef}
                id="plat-perfil-foto-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                tabIndex={-1}
                onChange={(e) => void onFoto(e)}
              />
              {foto !== null ? (
                <button type="button" className="plat-btn text small" onClick={() => setFoto(null)}>
                  Quitar
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <div className="plat-field">
          <label htmlFor="plat-perfil-nombre">Nombre completo</label>
          <input
            ref={nombreRef}
            id="plat-perfil-nombre"
            value={nombreCompleto}
            onChange={(e) => setNombreCompleto(e.target.value)}
            autoComplete="name"
            required
          />
        </div>
        <div className="plat-field">
          <label htmlFor="plat-perfil-email">Correo de contacto</label>
          <input
            id="plat-perfil-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
          <small>Se usa para comunicaciones; no para iniciar sesión.</small>
        </div>
        <div className="plat-perfil-seguridad">
          <span className="material-symbols-outlined" aria-hidden="true">
            lock
          </span>
          <div>
            <strong>Contraseña</strong>
            <small>Cambia tu contraseña cuando quieras.</small>
          </div>
          <button type="button" className="plat-btn text" onClick={onCambiarPassword}>
            Cambiar contraseña
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ModalPassword({ onClose, onCambiada }: { onClose: () => void; onCambiada: () => void }) {
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [ver, setVer] = useState<Record<'actual' | 'nueva' | 'confirmar', boolean>>({
    actual: false,
    nueva: false,
    confirmar: false,
  });
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const actualRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    actualRef.current?.focus();
  }, []);

  const guardar = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (actual === '') {
      setError('Escribe tu contraseña actual.');
      return;
    }
    if (!cumplePoliticaPassword(nueva)) {
      setError('La nueva contraseña no cumple la política de seguridad.');
      return;
    }
    if (nueva !== confirmar) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      await cambiarPassword({ passwordActual: actual, passwordNueva: nueva });
      onCambiada();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setEnviando(false);
    }
  };

  const campoPassword = (
    id: 'actual' | 'nueva' | 'confirmar',
    label: string,
    valor: string,
    setValor: (valor: string) => void,
    autoComplete: string,
    descritoPor?: string,
  ) => (
    <div className="plat-field">
      <label htmlFor={`plat-password-${id}`}>{label}</label>
      <div className="plat-password-control">
        <input
          ref={id === 'actual' ? actualRef : undefined}
          id={`plat-password-${id}`}
          type={ver[id] ? 'text' : 'password'}
          value={valor}
          onChange={(e) => {
            setValor(e.target.value);
            setError(null);
          }}
          autoComplete={autoComplete}
          aria-describedby={descritoPor}
          required
        />
        <button
          type="button"
          className="plat-password-eye"
          aria-label={`${ver[id] ? 'Ocultar' : 'Mostrar'} ${label.toLowerCase()}`}
          onClick={() => setVer((prev) => ({ ...prev, [id]: !prev[id] }))}
        >
          <span className="material-symbols-outlined" aria-hidden="true">
            {ver[id] ? 'visibility_off' : 'visibility'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      id="plat-password"
      titulo="Cambiar contraseña"
      subtitulo="Confirma tu contraseña actual y elige una nueva."
      icono="key"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="plat-btn text" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form="plat-password-form"
            className="plat-btn filled"
            disabled={enviando}
          >
            {enviando ? 'Guardando…' : 'Guardar contraseña'}
          </button>
        </>
      }
    >
      <form className="plat-modal-body" id="plat-password-form" onSubmit={(e) => void guardar(e)}>
        {error !== null ? <div className="plat-error">{error}</div> : null}
        {campoPassword('actual', 'Contraseña actual', actual, setActual, 'current-password')}
        {campoPassword(
          'nueva',
          'Nueva contraseña',
          nueva,
          setNueva,
          'new-password',
          'plat-reglas-password',
        )}
        <div className="plat-reglas" id="plat-reglas-password" aria-live="polite">
          {REQUISITOS_PASSWORD.map((regla) => {
            const cumple = regla.cumple(nueva);
            return (
              <span key={regla.id} className={`plat-regla${cumple ? ' cumplida' : ''}`}>
                <span className="material-symbols-outlined" aria-hidden="true">
                  {cumple ? 'check_circle' : 'circle'}
                </span>
                {regla.texto}
              </span>
            );
          })}
        </div>
        {campoPassword(
          'confirmar',
          'Confirmar nueva contraseña',
          confirmar,
          setConfirmar,
          'new-password',
        )}
        <p className="plat-nota">Al cambiarla se cerrarán tus otras sesiones activas.</p>
      </form>
    </Modal>
  );
}

function ModalCrear({
  onClose,
  onCreado,
}: {
  onClose: () => void;
  onCreado: (resultado: ColegioCreadoPlataforma) => void;
}) {
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (codigo.trim() === '' || nombre.trim() === '' || email.trim() === '') {
      setError('Escribe el código, el nombre y el correo del admin.');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      const resultado = await crearColegioPlataforma({
        codigo: codigo.trim(),
        nombre: nombre.trim(),
        emailContacto: email.trim(),
      });
      onCreado(resultado);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo crear el colegio.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      titulo="Crear colegio"
      subtitulo="Se crea el colegio y su admin en un solo paso."
      icono="add_business"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="plat-btn text" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form="plat-form-crear"
            className="plat-btn filled"
            disabled={enviando}
          >
            {enviando ? 'Creando…' : 'Crear colegio y admin'}
          </button>
        </>
      }
    >
      <form id="plat-form-crear" className="plat-modal-body" onSubmit={onSubmit} noValidate>
        {error !== null ? <div className="plat-error">{error}</div> : null}
        <div className="plat-grid-2">
          <div className="plat-field">
            <label htmlFor="plat-crear-codigo">Código del colegio</label>
            <input
              id="plat-crear-codigo"
              value={codigo}
              onChange={(e) => {
                setCodigo(e.target.value);
                setError(null);
              }}
              placeholder="sanjose"
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
            <small>
              Es el sufijo del login: el admin será <code>admin@código</code>.
            </small>
          </div>
          <div className="plat-field">
            <label htmlFor="plat-crear-nombre">Nombre</label>
            <input
              id="plat-crear-nombre"
              value={nombre}
              onChange={(e) => {
                setNombre(e.target.value);
                setError(null);
              }}
              placeholder="Colegio San José"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="plat-field">
          <label htmlFor="plat-crear-email">Correo del admin</label>
          <input
            id="plat-crear-email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
            placeholder="rector@colegio.edu.co"
            autoComplete="email"
            required
          />
          <small>Recibirá los enlaces de recuperación. Es obligatorio.</small>
        </div>
        <p>
          La contraseña temporal se muestra <strong>una sola vez</strong> al crear. El admin deberá
          cambiarla al entrar.
        </p>
      </form>
    </Modal>
  );
}

function ModalBaja({
  colegio,
  onClose,
  onHecho,
  onExportar,
}: {
  colegio: ColegioPlataforma;
  onClose: () => void;
  onHecho: () => void;
  onExportar: () => Promise<void>;
}) {
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const esperado = colegio.codigo.toUpperCase();
  const coincide = codigo.trim().toUpperCase() === esperado;

  const onSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!coincide) return;
    setError(null);
    setEnviando(true);
    try {
      await solicitarBajaColegio(colegio.id, codigo.trim());
      onHecho();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo programar la baja.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      titulo="Dar de baja el colegio"
      subtitulo={`${colegio.nombre} · ${colegio.codigo}`}
      icono="delete_forever"
      peligro
      onClose={onClose}
      footer={
        <>
          <button type="button" className="plat-btn text" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form="plat-form-baja"
            className="plat-btn danger"
            disabled={!coincide || enviando}
          >
            {enviando ? 'Programando…' : 'Programar baja'}
          </button>
        </>
      }
    >
      <form id="plat-form-baja" className="plat-modal-body" onSubmit={onSubmit} noValidate>
        {error !== null ? <div className="plat-error">{error}</div> : null}
        <p>
          El acceso del colegio se bloquea <strong>hoy mismo</strong>. Los datos se conservan{' '}
          <strong>30 días</strong>; durante ese tiempo puedes descargarlos o restaurar el colegio.
          Al vencer, se eliminan de forma definitiva.
        </p>
        <div className="plat-export-row">
          <span className="material-symbols-outlined" aria-hidden="true">
            description
          </span>
          <div className="file">
            <strong>
              colegio-{colegio.codigo}-{fechaArchivo()}.json
            </strong>
            <span>Copia completa · sin contraseñas ni sesiones</span>
          </div>
          <button type="button" className="plat-btn text small" onClick={() => void onExportar()}>
            <span className="material-symbols-outlined" aria-hidden="true">
              download
            </span>
            Descargar
          </button>
        </div>
        <div className="plat-callout">
          <span className="material-symbols-outlined" aria-hidden="true">
            info
          </span>
          <ul>
            <li>Se revocan todas las sesiones del colegio.</li>
            <li>El admin y su gente dejan de poder entrar.</li>
            <li>La baja se puede revertir dentro de la ventana.</li>
          </ul>
        </div>
        <div className="plat-field">
          <label htmlFor="plat-baja-codigo">
            Escribe <code>{esperado}</code> para confirmar
          </label>
          <input
            id="plat-baja-codigo"
            className="codigo"
            value={codigo}
            onChange={(e) => {
              setCodigo(e.target.value);
              setError(null);
            }}
            placeholder="Código del colegio"
            autoComplete="off"
            spellCheck={false}
            autoFocus
          />
          <small>Se distingue del nombre: es el código con el que entran sus usuarios.</small>
        </div>
      </form>
    </Modal>
  );
}

function ModalEnlace({
  usuario,
  enlace,
  enviado,
  emailContacto,
  colegio,
  onClose,
}: {
  usuario: string;
  enlace: string;
  enviado: boolean;
  emailContacto: string | null;
  colegio?: string;
  onClose: () => void;
}) {
  const [copiada, setCopiada] = useState(false);

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(enlace);
      setCopiada(true);
    } catch {
      setCopiada(false);
    }
  };

  return (
    <Modal
      titulo="Enlace de recuperación"
      subtitulo={colegio !== undefined ? `${colegio} · ${usuario}` : usuario}
      icono="link"
      onClose={onClose}
      footer={
        <button type="button" className="plat-btn filled" onClick={onClose}>
          Listo
        </button>
      }
    >
      <div className="plat-modal-body">
        <p>
          {enviado && emailContacto !== null ? (
            <>
              Enviamos el enlace a <strong>{emailContacto}</strong>. También puedes copiarlo y
              entregarlo por otro medio.
            </>
          ) : (
            <>
              No se pudo enviar por correo. Copia el enlace y entrégalo al admin por un canal
              seguro; no lo compartas en grupos.
            </>
          )}
        </p>
        <div className="plat-password">
          <code>{enlace}</code>
          <button type="button" className="plat-btn tonal small" onClick={() => void copiar()}>
            <span className="material-symbols-outlined" aria-hidden="true">
              {copiada ? 'check' : 'content_copy'}
            </span>
            {copiada ? 'Copiado' : 'Copiar'}
          </button>
        </div>
        <p>
          <strong>Vence en 30 minutos y se usa una sola vez.</strong> No es una contraseña temporal.
        </p>
      </div>
    </Modal>
  );
}

function ModalPasswordInicial({
  usuario,
  password,
  colegio,
  onClose,
}: {
  usuario: string;
  password: string;
  colegio?: string;
  onClose: () => void;
}) {
  const [copiada, setCopiada] = useState(false);

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(password);
      setCopiada(true);
    } catch {
      setCopiada(false);
    }
  };

  return (
    <Modal
      titulo="Contraseña inicial"
      subtitulo={colegio !== undefined ? `${colegio} · ${usuario}` : usuario}
      icono="key"
      onClose={onClose}
      footer={
        <button type="button" className="plat-btn filled" onClick={onClose}>
          Listo
        </button>
      }
    >
      <div className="plat-modal-body">
        <div className="plat-password">
          <code>{password}</code>
          <button type="button" className="plat-btn tonal small" onClick={() => void copiar()}>
            <span className="material-symbols-outlined" aria-hidden="true">
              {copiada ? 'check' : 'content_copy'}
            </span>
            {copiada ? 'Copiada' : 'Copiar'}
          </button>
        </div>
        <p>
          <strong>Se muestra una sola vez.</strong> Entrégasela al admin para su primer login; al
          entrar deberá cambiarla. Los resets posteriores usan enlaces mágicos.
        </p>
      </div>
    </Modal>
  );
}

function ModalConfirmar({
  titulo,
  mensaje,
  etiqueta,
  peligro,
  onConfirmar,
  onClose,
}: {
  titulo: string;
  mensaje: string;
  etiqueta: string;
  peligro: boolean;
  onConfirmar: () => Promise<void>;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const confirmar = async (): Promise<void> => {
    setError(null);
    setEnviando(true);
    try {
      await onConfirmar();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo completar la acción.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      titulo={titulo}
      icono={peligro ? 'warning' : 'help'}
      peligro={peligro}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="plat-btn text" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={`plat-btn ${peligro ? 'danger' : 'filled'}`}
            onClick={() => void confirmar()}
            disabled={enviando}
          >
            {enviando ? 'Guardando…' : etiqueta}
          </button>
        </>
      }
    >
      <div className="plat-modal-body">
        {error !== null ? <div className="plat-error">{error}</div> : null}
        <p>{mensaje}</p>
      </div>
    </Modal>
  );
}

export default function PlataformaPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: sesion, isError: sesionError } = useSesion();
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [expandido, setExpandido] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [perfilAbierto, setPerfilAbierto] = useState(false);
  const [passwordAbierto, setPasswordAbierto] = useState(false);
  const [bannerBajaVisible, setBannerBajaVisible] = useState(true);
  const [solicitudesAbiertas, setSolicitudesAbiertas] = useState(false);

  useEffect(() => {
    document.title = 'Colegios · Plataforma · EduPlatform';
  }, []);

  useEffect(() => {
    if (bannerBajaRevisado()) setBannerBajaVisible(false);
  }, []);

  useEffect(() => {
    if (sesionError) router.replace('/login');
  }, [sesionError, router]);

  useEffect(() => {
    if (sesion === undefined) return;
    if (sesion.tipo !== 'plataforma') {
      router.replace('/dashboard');
      return;
    }
    if (sesion.plataformaUsuario.debeCambiarPassword) {
      router.replace('/cambiar-password');
    }
  }, [sesion, router]);

  const plataforma = sesion?.tipo === 'plataforma' ? sesion.plataformaUsuario : null;
  const listo = plataforma !== null && !plataforma.debeCambiarPassword;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['plataforma', 'colegios'],
    queryFn: listarColegiosPlataforma,
    enabled: listo,
    staleTime: 15_000,
    retry: false,
  });

  const recuperaciones = useQuery<SolicitudRecuperacionAdminPlataforma[]>({
    queryKey: ['plataforma', 'recuperaciones'],
    queryFn: listarRecuperacionesAdminPlataforma,
    enabled: listo,
    staleTime: 15_000,
    retry: false,
  });

  const avisar = useCallback((mensaje: string, tono: 'error' | 'exito' = 'exito'): void => {
    setAviso({ mensaje, tono });
  }, []);

  const errorDe = useCallback((err: unknown): void => {
    setAviso({
      mensaje: err instanceof ApiError ? err.message : 'No se pudo completar la acción.',
      tono: 'error',
    });
  }, []);

  const invalidar = useCallback((): Promise<void> => {
    return queryClient.invalidateQueries({ queryKey: ['plataforma', 'colegios'] });
  }, [queryClient]);

  const colegios = useMemo(() => data?.colegios ?? [], [data]);
  const solicitudes = recuperaciones.data ?? [];
  const primeraSolicitud = solicitudes[0];
  const colegiosConSolicitud = new Set(solicitudes.map((solicitud) => solicitud.colegioId)).size;

  const conteos = useMemo(() => {
    return {
      total: colegios.length,
      activos: colegios.filter((c) => c.estado === 'ACTIVO').length,
      suspendidos: colegios.filter((c) => c.estado === 'SUSPENDIDO').length,
      bajas: colegios.filter((c) => c.estado === 'PENDIENTE_ELIMINACION').length,
    };
  }, [colegios]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return colegios.filter((c) => {
      const estadoOk =
        filtro === 'todos' ||
        (filtro === 'activo' && c.estado === 'ACTIVO') ||
        (filtro === 'suspendido' && c.estado === 'SUSPENDIDO') ||
        (filtro === 'baja' && c.estado === 'PENDIENTE_ELIMINACION');
      if (!estadoOk) return false;
      if (q === '') return true;
      const texto = [
        c.nombre,
        c.codigo,
        c.admin?.usuario ?? '',
        c.admin?.nombres ?? '',
        c.admin?.apellidos ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return texto.includes(q);
    });
  }, [colegios, filtro, busqueda]);

  const bajasProgramadas = useMemo(() => {
    return colegios
      .filter((c) => c.estado === 'PENDIENTE_ELIMINACION')
      .sort((a, b) => {
        const da = a.purgaEn === null ? Number.POSITIVE_INFINITY : new Date(a.purgaEn).getTime();
        const db = b.purgaEn === null ? Number.POSITIVE_INFINITY : new Date(b.purgaEn).getTime();
        return da - db;
      });
  }, [colegios]);

  const proximaBaja = bajasProgramadas[0] ?? null;
  const diasProximaBaja = proximaBaja === null ? null : diasRestantes(proximaBaja.purgaEn);

  const alternarFila = (id: string): void => {
    setExpandido((actual) => (actual === id ? null : id));
  };

  const cambiarFiltro = (nuevo: Filtro): void => {
    setFiltro(nuevo);
    setExpandido(null);
  };

  const revisarBajas = (): void => {
    marcarBannerBajaRevisado();
    setBannerBajaVisible(false);
    setFiltro('baja');
    setBusqueda('');
    setExpandido(null);
  };

  const salir = async (): Promise<void> => {
    try {
      await cerrarSesion();
    } catch {
      // La cookie se limpia igual en el cliente.
    } finally {
      queryClient.removeQueries({ queryKey: SESION_KEY });
      router.replace('/login');
    }
  };

  const exportar = async (colegio: ColegioPlataforma): Promise<void> => {
    try {
      const blob = await exportarDatosColegio(colegio.id);
      descargar(blob, `colegio-${colegio.codigo}-${fechaArchivo()}.json`);
      avisar('Copia de datos descargada.');
    } catch (err) {
      errorDe(err);
    }
  };

  const reset = async (colegio: ColegioPlataforma): Promise<void> => {
    try {
      const resultado = await resetPasswordAdminPlataforma(colegio.id);
      setModal({
        tipo: 'enlace',
        usuario: resultado.usuario,
        enlace: resultado.enlace,
        enviado: resultado.enviado,
        emailContacto: resultado.emailContacto,
        colegio: colegio.nombre,
      });
      avisar(
        resultado.enviado
          ? 'Enlace de recuperación enviado al correo del admin.'
          : 'Enlace generado; entrégalo por un canal seguro.',
      );
      await invalidar();
    } catch (err) {
      errorDe(err);
    }
  };

  const desbloquear = async (colegio: ColegioPlataforma): Promise<void> => {
    try {
      const resultado = await desbloquearAdminPlataforma(colegio.id);
      avisar(`Cuenta de ${resultado.usuario} desbloqueada.`);
      await invalidar();
    } catch (err) {
      errorDe(err);
    }
  };

  const restablecerRecuperacion = async (
    solicitud: SolicitudRecuperacionAdminPlataforma,
  ): Promise<void> => {
    try {
      const resultado = await restablecerRecuperacionAdminPlataforma(solicitud.id);
      setModal({
        tipo: 'enlace',
        usuario: resultado.usuario,
        enlace: resultado.enlace,
        enviado: resultado.enviado,
        emailContacto: resultado.emailContacto,
        colegio: solicitud.colegioNombre,
      });
      avisar(
        resultado.enviado
          ? 'Enlace de recuperación enviado al admin.'
          : 'Enlace generado; entrégalo por un canal seguro.',
      );
      await queryClient.invalidateQueries({ queryKey: ['plataforma', 'recuperaciones'] });
      await invalidar();
    } catch (err) {
      errorDe(err);
    }
  };

  const restaurar = async (colegio: ColegioPlataforma): Promise<void> => {
    try {
      await restaurarColegio(colegio.id);
      setExpandido(null);
      avisar('Colegio restaurado. El admin vuelve a poder entrar.');
      await invalidar();
    } catch (err) {
      errorDe(err);
    }
  };

  const abrirConfirmar = (accion: 'suspender' | 'activar', colegio: ColegioPlataforma): void => {
    const textos = {
      suspender: {
        titulo: 'Suspender el colegio',
        mensaje:
          'Nadie del colegio podrá entrar hasta que lo reactives. Los datos se conservan intactos.',
        etiqueta: 'Suspender',
      },
      activar: {
        titulo: 'Activar el colegio',
        mensaje: 'El colegio pasa a estado activo; su admin puede seguir entrando.',
        etiqueta: 'Activar',
      },
    } as const;
    const texto = textos[accion];
    setModal({
      tipo: 'confirmar',
      ...texto,
      accion,
      colegio,
    });
  };

  const ejecutarConfirmacion = async (): Promise<void> => {
    if (modal === null || modal.tipo !== 'confirmar') return;
    const colegio = modal.colegio;
    await cambiarEstadoColegio(colegio.id, modal.accion === 'suspender' ? 'SUSPENDIDO' : 'ACTIVO');
    avisar(modal.accion === 'suspender' ? 'Colegio suspendido.' : 'Colegio reactivado.');
    setModal(null);
    setExpandido(null);
    await invalidar();
  };

  if (!listo) {
    return (
      <main className="plat-cargando">
        <p className="m3-body-medium">Cargando la consola…</p>
      </main>
    );
  }

  return (
    <div className="plat-page">
      <header className="plat-topbar">
        <div className="plat-brand">
          <NextImage
            src="/icon.svg"
            alt=""
            className="plat-brand-mark"
            width={36}
            height={36}
            unoptimized
            priority
          />
          <span className="plat-brand-name">EduPlatform</span>
        </div>
        <div className="plat-user">
          <button
            type="button"
            className="plat-user-button"
            onClick={() => setPerfilAbierto(true)}
            aria-haspopup="dialog"
            aria-label="Abrir mi perfil"
          >
            <span
              className={`plat-avatar${plataforma.fotoUrl !== null ? ' con-foto' : ''}`}
              style={
                plataforma.fotoUrl !== null
                  ? { backgroundImage: `url("${plataforma.fotoUrl}")` }
                  : undefined
              }
              aria-hidden="true"
            >
              {plataforma.fotoUrl === null
                ? inicialesVisible({
                    usuario: plataforma.usuario,
                    nombres: plataforma.nombreCompleto,
                  })
                : null}
            </span>
            <span className="plat-user-text">
              <strong>{plataforma.nombreCompleto || plataforma.usuario}</strong>
            </span>
          </button>
          <button
            type="button"
            className="plat-icon-btn"
            onClick={() => void salir()}
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              logout
            </span>
          </button>
        </div>
      </header>

      <main className="plat-main">
        <div className="plat-page-head">
          <div>
            <p className="plat-eyebrow">Administración</p>
            <h1 className="plat-title">{plural(conteos.total, 'colegio', 'colegios')}</h1>
          </div>
          <div className="plat-head-actions">
            <button
              type="button"
              className="plat-btn filled plat-crear-btn"
              onClick={() => setModal({ tipo: 'crear' })}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                add
              </span>
              Crear colegio
            </button>
          </div>
        </div>

        {isError ? (
          <div className="plat-alerta" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">
              error
            </span>
            <span>No se pudieron cargar los colegios.</span>
            <button type="button" className="plat-btn text small" onClick={() => void refetch()}>
              Reintentar
            </button>
          </div>
        ) : null}

        {primeraSolicitud !== undefined ? (
          <section className="plat-solicitudes" aria-labelledby="plat-solicitudes-titulo">
            <div className="plat-solicitudes-line">
              <span className="plat-solicitudes-icon" aria-hidden="true">
                <span className="material-symbols-outlined">notification_important</span>
              </span>
              <div className="plat-solicitudes-copy">
                <h2 id="plat-solicitudes-titulo">
                  {plural(solicitudes.length, 'solicitud de acceso', 'solicitudes de acceso')}
                </h2>
                <span>
                  {solicitudes.length === 1
                    ? `${primeraSolicitud.nombres.trim() || primeraSolicitud.usuario} · ${primeraSolicitud.colegioNombre}`
                    : `${plural(solicitudes.length, 'administrador', 'administradores')} de ${plural(colegiosConSolicitud, 'colegio', 'colegios')}`}
                </span>
              </div>
              <button
                type="button"
                className="plat-btn text small plat-solicitudes-toggle"
                aria-controls="plat-solicitudes-detalle"
                aria-expanded={solicitudesAbiertas}
                aria-label={
                  solicitudesAbiertas
                    ? 'Ocultar solicitudes de acceso'
                    : 'Revisar solicitudes de acceso'
                }
                onClick={() => setSolicitudesAbiertas((abiertas) => !abiertas)}
              >
                Revisar
                <span className="material-symbols-outlined" aria-hidden="true">
                  {solicitudesAbiertas ? 'expand_less' : 'expand_more'}
                </span>
              </button>
            </div>
            <div
              className="plat-solicitudes-detalle"
              id="plat-solicitudes-detalle"
              role="list"
              aria-label="Solicitudes de acceso pendientes"
              hidden={!solicitudesAbiertas}
            >
              {solicitudes.map((solicitud) => (
                <div className="plat-solicitud-row" role="listitem" key={solicitud.id}>
                  <span className="plat-solicitud-avatar" aria-hidden="true">
                    {inicialesVisible(solicitud)}
                  </span>
                  <div className="plat-solicitud-copy">
                    <strong>{nombreVisible(solicitud)}</strong>
                    <span>
                      {solicitud.usuario} · {solicitud.colegioNombre} ({solicitud.colegioCodigo})
                    </span>
                    <small>
                      Solicitada el {new Date(solicitud.creadaEn).toLocaleString('es-CO')}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="plat-btn filled small"
                    aria-label={`Restablecer acceso de ${nombreVisible(solicitud)}`}
                    onClick={() => void restablecerRecuperacion(solicitud)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">
                      lock_reset
                    </span>
                    Restablecer
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {bannerBajaVisible && bajasProgramadas.length > 0 && proximaBaja !== null ? (
          <section className="plat-banner-baja" aria-labelledby="plat-banner-baja-titulo">
            <span className="plat-banner-baja-icon" aria-hidden="true">
              <span className="material-symbols-outlined">schedule</span>
            </span>
            <div className="plat-banner-baja-copy">
              <strong id="plat-banner-baja-titulo">
                {bajasProgramadas.length === 1 ? 'Baja programada' : 'Bajas programadas'}
              </strong>
              <span>
                {bajasProgramadas.length === 1 ? '' : 'La más próxima: '}
                {proximaBaja.nombre}
                {diasProximaBaja === null
                  ? ' tiene una baja programada.'
                  : ` se elimina en ${diasProximaBaja} días (${fechaCorta(proximaBaja.purgaEn)}).`}
              </span>
            </div>
            <button
              type="button"
              className="plat-btn small plat-banner-baja-btn"
              onClick={revisarBajas}
              aria-label={
                bajasProgramadas.length === 1
                  ? 'Revisar la baja programada'
                  : `Revisar las ${bajasProgramadas.length} bajas programadas`
              }
            >
              Revisar
              <span className="material-symbols-outlined" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </section>
        ) : null}

        <div className="plat-toolbar">
          <label className="plat-search">
            <span className="material-symbols-outlined" aria-hidden="true">
              search
            </span>
            <input
              type="search"
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                setExpandido(null);
              }}
              placeholder="Buscar por colegio, código o admin…"
              aria-label="Buscar colegios"
            />
          </label>
          <div className="plat-chips" role="group" aria-label="Filtrar por estado">
            {FILTROS.map((f) => {
              const n =
                f.id === 'todos'
                  ? conteos.total
                  : f.id === 'activo'
                    ? conteos.activos
                    : f.id === 'suspendido'
                      ? conteos.suspendidos
                      : conteos.bajas;
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`plat-chip${filtro === f.id ? ' active' : ''}`}
                  aria-pressed={filtro === f.id}
                  onClick={() => cambiarFiltro(f.id)}
                >
                  {f.id === 'todos' ? (
                    f.label
                  ) : (
                    <>
                      <b>{n}</b> {f.label}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="plat-sheet">
          {isLoading ? (
            <div className="plat-empty">Cargando colegios…</div>
          ) : filtrados.length === 0 ? (
            <div className="plat-empty">
              {colegios.length === 0
                ? 'Todavía no hay colegios. Crea el primero.'
                : 'No hay colegios que coincidan con el filtro.'}
            </div>
          ) : (
            <table className="plat-table">
              <thead>
                <tr>
                  <th scope="col">Colegio</th>
                  <th scope="col">Administrador</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="plat-th-acciones">
                    <span className="plat-sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((colegio) => {
                  const info = estadoInfo(colegio.estado);
                  const dias = diasRestantes(colegio.purgaEn);
                  const pendiente = colegio.estado === 'PENDIENTE_ELIMINACION';
                  const abierto = expandido === colegio.id;
                  const accionesId = `plat-acciones-${colegio.id}`;
                  return (
                    <Fragment key={colegio.id}>
                      <tr
                        className={`plat-fila${pendiente ? ' plat-row-baja' : ''}${abierto ? ' plat-fila-abierta' : ''}`}
                        onClick={() => alternarFila(colegio.id)}
                      >
                        <td>
                          <div className="plat-colegio-cell">
                            <div className="plat-colegio-avatar">
                              {inicialesVisible({
                                usuario: colegio.codigo,
                                nombres: colegio.nombre,
                              })}
                            </div>
                            <div>
                              <div className="plat-name">{colegio.nombre}</div>
                              <div className="plat-code">
                                <code>{colegio.codigo}</code>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="plat-admin-cell">
                          {colegio.admin === null ? (
                            <span className="plat-sin-admin">Sin admin</span>
                          ) : (
                            <>
                              <strong>{adminNombre(colegio)}</strong>
                              <span>
                                {colegio.admin.usuario}
                                {colegio.admin.emailContacto !== null
                                  ? ` · ${colegio.admin.emailContacto}`
                                  : ''}
                                {' · '}
                                {fechaHora(colegio.admin.ultimoAcceso)}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="plat-td-estado">
                          <span className={`plat-estado ${info.clase}`}>
                            <span className="plat-dot" />
                            {info.label}
                          </span>
                          {pendiente ? (
                            <span className="plat-restante">
                              {dias ?? 0} días · purga el {fechaCorta(colegio.purgaEn)}
                            </span>
                          ) : null}
                        </td>
                        <td className="plat-td-toggle">
                          <button
                            type="button"
                            className="plat-row-toggle"
                            aria-expanded={abierto}
                            aria-controls={accionesId}
                            aria-label={`${abierto ? 'Ocultar' : 'Mostrar'} acciones de ${colegio.nombre}`}
                            title={`${abierto ? 'Ocultar' : 'Mostrar'} acciones`}
                            onClick={(e) => {
                              e.stopPropagation();
                              alternarFila(colegio.id);
                            }}
                          >
                            <span className="material-symbols-outlined" aria-hidden="true">
                              {abierto ? 'expand_less' : 'expand_more'}
                            </span>
                          </button>
                        </td>
                      </tr>
                      <tr id={accionesId} className="plat-fila-acciones" hidden={!abierto}>
                        <td colSpan={4}>
                          <div className="plat-inline-acciones">
                            {pendiente ? (
                              <>
                                <button
                                  type="button"
                                  className="plat-btn tonal small"
                                  onClick={() => void restaurar(colegio)}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">
                                    restore
                                  </span>
                                  Restaurar
                                </button>
                                <button
                                  type="button"
                                  className="plat-btn small"
                                  onClick={() => void exportar(colegio)}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">
                                    download
                                  </span>
                                  Datos
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="plat-btn filled small"
                                  onClick={() =>
                                    abrirConfirmar(
                                      colegio.estado === 'ACTIVO' ? 'suspender' : 'activar',
                                      colegio,
                                    )
                                  }
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">
                                    {colegio.estado === 'ACTIVO' ? 'pause_circle' : 'play_circle'}
                                  </span>
                                  {colegio.estado === 'ACTIVO' ? 'Suspender' : 'Reactivar'}
                                </button>
                                {colegio.admin !== null ? (
                                  <>
                                    <button
                                      type="button"
                                      className="plat-btn tonal small"
                                      onClick={() => void reset(colegio)}
                                    >
                                      <span
                                        className="material-symbols-outlined"
                                        aria-hidden="true"
                                      >
                                        key
                                      </span>
                                      Reset clave
                                    </button>
                                    <button
                                      type="button"
                                      className="plat-btn small"
                                      disabled={!colegio.admin.bloqueado}
                                      title={
                                        !colegio.admin.bloqueado
                                          ? 'La cuenta del admin no está bloqueada'
                                          : undefined
                                      }
                                      onClick={() => void desbloquear(colegio)}
                                    >
                                      <span
                                        className="material-symbols-outlined"
                                        aria-hidden="true"
                                      >
                                        lock_open
                                      </span>
                                      Desbloquear
                                    </button>
                                  </>
                                ) : null}
                                <button
                                  type="button"
                                  className="plat-btn small"
                                  onClick={() => void exportar(colegio)}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">
                                    download
                                  </span>
                                  Datos
                                </button>
                                <button
                                  type="button"
                                  className="plat-btn danger-outlined small plat-accion-baja"
                                  onClick={() => setModal({ tipo: 'baja', colegio })}
                                >
                                  <span className="material-symbols-outlined" aria-hidden="true">
                                    delete
                                  </span>
                                  Dar de baja
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>

      {modal?.tipo === 'crear' ? (
        <ModalCrear
          onClose={() => setModal(null)}
          onCreado={(resultado) => {
            setModal({
              tipo: 'inicial',
              usuario: resultado.admin.usuario,
              password: resultado.passwordTemporal,
              colegio: resultado.colegio.nombre,
            });
            avisar('Colegio creado. La contraseña temporal se muestra una sola vez.');
            void invalidar();
          }}
        />
      ) : null}

      {modal?.tipo === 'baja' ? (
        <ModalBaja
          colegio={modal.colegio}
          onClose={() => setModal(null)}
          onHecho={() => {
            setModal(null);
            setExpandido(null);
            avisar('Baja programada. El colegio se elimina al vencer los 30 días.');
            void invalidar();
          }}
          onExportar={() => exportar(modal.colegio)}
        />
      ) : null}

      {modal?.tipo === 'inicial' ? (
        <ModalPasswordInicial
          usuario={modal.usuario}
          password={modal.password}
          {...(modal.colegio !== undefined ? { colegio: modal.colegio } : {})}
          onClose={() => setModal(null)}
        />
      ) : null}

      {modal?.tipo === 'enlace' ? (
        <ModalEnlace
          usuario={modal.usuario}
          enlace={modal.enlace}
          enviado={modal.enviado}
          emailContacto={modal.emailContacto}
          {...(modal.colegio !== undefined ? { colegio: modal.colegio } : {})}
          onClose={() => setModal(null)}
        />
      ) : null}

      {modal?.tipo === 'confirmar' ? (
        <ModalConfirmar
          titulo={modal.titulo}
          mensaje={modal.mensaje}
          etiqueta={modal.etiqueta}
          peligro={false}
          onConfirmar={ejecutarConfirmacion}
          onClose={() => setModal(null)}
        />
      ) : null}

      {perfilAbierto ? (
        <ModalPerfil
          usuario={plataforma}
          onClose={() => setPerfilAbierto(false)}
          onGuardado={() => {
            setPerfilAbierto(false);
            avisar('Perfil actualizado.');
            void queryClient.invalidateQueries({ queryKey: SESION_KEY });
          }}
          onCambiarPassword={() => {
            setPerfilAbierto(false);
            setPasswordAbierto(true);
          }}
        />
      ) : null}

      {passwordAbierto ? (
        <ModalPassword
          onClose={() => setPasswordAbierto(false)}
          onCambiada={() => {
            setPasswordAbierto(false);
            avisar('Contraseña actualizada. Se cerraron tus otras sesiones.');
          }}
        />
      ) : null}

      {aviso !== null ? (
        <Toast
          mensaje={aviso.mensaje}
          tono={aviso.tono}
          duracion={4200}
          onCerrar={() => setAviso(null)}
        />
      ) : null}
    </div>
  );
}
