/**
 * PlataformaService — reglas del nivel plataforma (SUPER_ADMIN).
 *
 * Cinco poderes: crear colegio + su admin, listar colegios con su admin,
 * resetear la contraseña del admin, desbloquearlo y atender su cola de recuperación. El admin
 * no se reemplaza ni se elimina: la persona cambia su parte local del usuario
 * desde su perfil. Nada de personas, estudiantes, personal ni matrículas: los
 * módulos de tenant ya rechazan una sesión de plataforma.
 *
 * La contraseña temporal se devuelve UNA vez y nunca se escribe en logs; se
 * guarda el hash bcrypt 12 y `debe_cambiar_password = true`.
 */
import { Injectable, Logger } from '@nestjs/common';
import bcrypt from 'bcrypt';
import {
  DIAS_RETENCION_ELIMINACION,
  ErrorCodes,
  esCodigoPlataforma,
  EstadoColegio,
  sufijoDeUsuario,
  type AdminColegioPlataforma,
  type ActualizarPerfilPlataformaDatos,
  type CambiarEstadoColegio,
  type ColegioCreadoPlataforma,
  type ColegioPlataforma,
  type CrearColegioPlataformaDatos,
  type DesbloqueoAdminPlataforma,
  type EliminarColegioPlataforma,
  type ExportacionColegio,
  type ListaColegiosPlataforma,
  type PasswordTemporalPlataforma,
  type PerfilPlataformaActualizado,
  type PurgaColegiosPlataforma,
  type RestaurarColegioPlataforma,
  type SolicitudRecuperacionAdminPlataforma,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { AuthService } from '../auth/auth.service';
import { LoginAttemptsService } from '../auth/login-attempts.service';
import type { AuthContext } from '../auth/auth.types';
import { EnlacesRecuperacionService } from '../recuperacion/enlaces-recuperacion.service';
import { RecuperacionRepository } from '../recuperacion/recuperacion.repository';
import { generarPasswordTemporal } from './password-temporal';
import { PlataformaRepository, type FilaColegioAdmin } from './plataforma.repository';

const COSTO_BCRYPT = 12;
const MAX_FOTO_BYTES = 2 * 1024 * 1024;

/**
 * Valida la firma real de la imagen, no solo el `data:` declarado. Así una
 * cadena `data:image/png` con bytes arbitrarios no llega a la base.
 */
function validarFotoPerfil(dataUrl: string | null): string | null {
  if (dataUrl === null) return null;
  const coincidencia = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (coincidencia === null) {
    throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'La foto no tiene un formato válido');
  }
  const mime = coincidencia[1];
  const bytes = Buffer.from(coincidencia[2] ?? '', 'base64');
  if (bytes.length === 0 || bytes.length > MAX_FOTO_BYTES) {
    throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'La foto supera el máximo de 2 MB');
  }
  const esPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const esJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const esWebp =
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP';
  const firmaOk =
    (mime === 'png' && esPng) || (mime === 'jpeg' && esJpeg) || (mime === 'webp' && esWebp);
  if (!firmaOk) {
    throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'La foto no coincide con su tipo de imagen');
  }
  return dataUrl;
}

function aAdmin(fila: FilaColegioAdmin): AdminColegioPlataforma | null {
  if (fila.adminId === null || fila.adminUsuario === null) return null;
  return {
    id: fila.adminId,
    usuario: fila.adminUsuario,
    nombres: fila.adminNombres ?? '',
    apellidos: fila.adminApellidos ?? '',
    emailContacto: fila.adminEmailContacto,
    activo: fila.adminActivo === true,
    bloqueado: fila.adminBloqueadoHasta !== null && fila.adminBloqueadoHasta.getTime() > Date.now(),
    debeCambiarPassword: fila.adminDebeCambiarPassword === true,
    ultimoAcceso: fila.adminUltimoAcceso?.toISOString() ?? null,
  };
}

@Injectable()
export class PlataformaService {
  private readonly logger = new Logger(PlataformaService.name);

  constructor(
    private readonly repo: PlataformaRepository,
    private readonly recuperacion: RecuperacionRepository,
    private readonly enlaces: EnlacesRecuperacionService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly intentos: LoginAttemptsService,
  ) {}

  async listar(): Promise<ListaColegiosPlataforma> {
    const filas = await this.repo.listar();
    const porColegio = new Map<string, ColegioPlataforma>();

    // El índice único garantiza un solo admin activo por colegio; si una base
    // antigua tuviera filas históricas, se conserva la primera (la más antigua
    // por el orden del repositorio) y la consola no duplica la fila.
    for (const fila of filas) {
      if (porColegio.has(fila.colegioId)) continue;
      const eliminadoEn = fila.eliminadoEn?.toISOString() ?? null;
      porColegio.set(fila.colegioId, {
        id: fila.colegioId,
        codigo: fila.codigo,
        nombre: fila.nombre,
        estado: fila.estado as ColegioPlataforma['estado'],
        eliminadoEn,
        purgaEn:
          eliminadoEn === null
            ? null
            : new Date(
                new Date(eliminadoEn).getTime() + DIAS_RETENCION_ELIMINACION * 24 * 60 * 60 * 1000,
              ).toISOString(),
        admin: aAdmin(fila),
      });
    }

    return { colegios: [...porColegio.values()] };
  }

  async crear(datos: CrearColegioPlataformaDatos, actor: string): Promise<ColegioCreadoPlataforma> {
    if (esCodigoPlataforma(datos.codigo)) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        '«eduplatform» es un código reservado para el nivel plataforma',
      );
    }
    if ((await this.repo.buscarPorCodigo(datos.codigo)) !== null) {
      throw apiError(
        ErrorCodes.ALREADY_EXISTS,
        409,
        `Ya existe un colegio con el código «${datos.codigo}».`,
      );
    }

    const usuario = datos.usuario ?? `admin@${datos.codigo}`;
    if (sufijoDeUsuario(usuario) !== datos.codigo.toLowerCase()) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'El usuario del admin debe terminar en «@codigo-del-colegio»',
      );
    }

    const passwordTemporal = generarPasswordTemporal();
    const passwordHash = await bcrypt.hash(passwordTemporal, COSTO_BCRYPT);

    const { colegio, admin } = await this.repo.crearColegio({
      codigo: datos.codigo,
      nombre: datos.nombre,
      usuario,
      emailContacto: datos.emailContacto,
      passwordHash,
    });

    await this.audit.registrar({
      accion: 'CREATE',
      entidad: 'colegios',
      entidadId: colegio.id,
      colegioId: colegio.id,
      metadata: { motivo: `Alta de colegio ${colegio.codigo} y admin ${usuario} (${actor})` },
    });

    return {
      colegio: {
        id: colegio.id,
        codigo: colegio.codigo,
        nombre: colegio.nombre,
        estado: colegio.estado as ColegioCreadoPlataforma['colegio']['estado'],
      },
      admin: {
        id: admin.id,
        usuario: admin.usuario,
        nombres: admin.nombres ?? '',
        apellidos: admin.apellidos ?? '',
        emailContacto: admin.emailContacto,
        activo: true,
        bloqueado: false,
        debeCambiarPassword: true,
        ultimoAcceso: null,
      },
      passwordTemporal,
    };
  }

  async cambiarEstado(
    colegioId: string,
    datos: CambiarEstadoColegio,
    actor: string,
  ): Promise<ColegioCreadoPlataforma['colegio']> {
    const actual = await this.repo.buscarPorId(colegioId);
    if (actual === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'No existe un colegio con ese id');
    }
    // M-03: un colegio pendiente solo sale de ese estado con /restaurar, que
    // limpia `deleted_at`. Si se permitiera ACTIVO aquí, quedaría activo pero
    // con fecha de baja y la purga de 30 días dejaría de verlo.
    if (actual.estado === EstadoColegio.PENDIENTE_ELIMINACION || actual.eliminadoEn !== null) {
      throw apiError(
        ErrorCodes.CONFLICT,
        409,
        'El colegio está pendiente de eliminación; usa «Restaurar» para reactivarlo',
      );
    }
    const colegio = await this.repo.cambiarEstado(colegioId, datos.estado);
    if (colegio === null) {
      // Carrera con una baja: el UPDATE condicional no encontró una fila viva.
      throw apiError(
        ErrorCodes.CONFLICT,
        409,
        'El estado del colegio cambió mientras se actualizaba; recarga e intenta de nuevo',
      );
    }
    // El contexto público se cachea hasta 10 min: sin invalidarlo, el login
    // seguiría mostrando el paso de contraseña de un colegio suspendido.
    this.auth.invalidarContextoColegio({ codigo: colegio.codigo });
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'colegios',
      entidadId: colegio.id,
      colegioId: colegio.id,
      metadata: { motivo: `Estado del colegio a ${datos.estado} (${actor})` },
    });
    return {
      id: colegio.id,
      codigo: colegio.codigo,
      nombre: colegio.nombre,
      estado: colegio.estado as ColegioCreadoPlataforma['colegio']['estado'],
    };
  }

  async resetAdminPassword(colegioId: string, actor: string): Promise<PasswordTemporalPlataforma> {
    const admin = await this.repo.findAdminActivo(colegioId);
    if (admin === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe o no tiene un admin activo');
    }
    const enlace = await this.enlaces.crear({
      colegioId,
      usuarioId: admin.id,
      usuario: admin.usuario,
      emailContacto: admin.emailContacto,
      revocarSesiones: true,
      invalidarPassword: true,
    });
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'usuarios',
      entidadId: admin.id,
      colegioId,
      metadata: {
        motivo: `Enlace mágico del admin ${admin.usuario} generado por ${actor}`,
        cambios: { enviado: { antes: null, despues: enlace.enviado } },
      },
    });
    this.logger.log(`Enlace de recuperación del admin del colegio ${colegioId}`);
    return { usuario: admin.usuario, ...enlace };
  }

  /** Quita el bloqueo por intentos fallidos sin tocar la contraseña ni la sesión. */
  async desbloquearAdmin(colegioId: string, actor: string): Promise<DesbloqueoAdminPlataforma> {
    const admin = await this.repo.findAdminActivo(colegioId);
    if (admin === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe o no tiene un admin activo');
    }
    const limpiado = await this.repo.limpiarBloqueoAdmin(colegioId, admin.id);
    if (!limpiado) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'No se pudo desbloquear al admin del colegio');
    }
    this.intentos.limpiar(admin.usuario);
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'usuarios',
      entidadId: admin.id,
      colegioId,
      metadata: {
        motivo: `Desbloqueo del admin ${admin.usuario} por ${actor}`,
      },
    });
    this.logger.log(`Admin del colegio ${colegioId} desbloqueado`);
    return { usuario: admin.usuario, desbloqueado: true };
  }

  /** Cola visible de recuperaciones de admin; no se mezcla con la del colegio. */
  async listarRecuperacionesAdmin(): Promise<SolicitudRecuperacionAdminPlataforma[]> {
    const filas = await this.recuperacion.listarPendientesPlataforma();
    return filas.map((fila) => ({
      id: fila.id,
      colegioId: fila.colegioId,
      colegioNombre: fila.colegioNombre,
      colegioCodigo: fila.colegioCodigo,
      usuarioId: fila.usuarioId,
      usuario: fila.usuario,
      nombres: fila.nombres ?? '',
      apellidos: fila.apellidos ?? '',
      emailContacto: fila.emailContacto,
      creadaEn: fila.creadaEn.toISOString(),
    }));
  }

  /** Atiende una recuperación de admin con un enlace mágico, nunca una temporal. */
  async restablecerRecuperacionAdmin(
    solicitudId: string,
    actorEmail: string,
    actorId: string,
  ): Promise<PasswordTemporalPlataforma> {
    const solicitud = await this.recuperacion.findPendientePlataforma(solicitudId);
    if (solicitud === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Solicitud no encontrada o ya atendida');
    }
    const admin = await this.repo.findAdminActivo(solicitud.colegioId);
    if (admin === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no tiene un admin activo');
    }
    const enlace = await this.enlaces.crear({
      colegioId: solicitud.colegioId,
      usuarioId: admin.id,
      usuario: admin.usuario,
      emailContacto: admin.emailContacto ?? solicitud.emailContacto,
      solicitudId,
      revocarSesiones: true,
      invalidarPassword: true,
    });
    await this.recuperacion.marcarEnviadaPlataforma(solicitudId, admin.id);
    void actorId;
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'solicitudes_recuperacion',
      entidadId: solicitudId,
      colegioId: solicitud.colegioId,
      metadata: {
        motivo: `Recuperación de admin atendida con enlace mágico por ${actorEmail}`,
        cambios: { estado: { antes: 'PENDIENTE', despues: 'ENVIADA' } },
      },
    });
    return { usuario: admin.usuario, ...enlace };
  }

  /**
   * Baja definitiva: exige el código del colegio como confirmación (no un
   * booleano), borra todos sus datos y deja el rastro en la auditoría de
   * plataforma (sin colegio_id, porque el colegio ya no existe).
   */
  /**
   * Baja con ventana de arrepentimiento: bloquea el colegio, revoca todas sus
   * sesiones y guarda la fecha. Los datos siguen ahí 30 días; si no se
   * restauran, la purga automática los borra.
   */
  async solicitarEliminacion(
    colegioId: string,
    confirmar: string,
    actor: string,
  ): Promise<EliminarColegioPlataforma> {
    const colegio = await this.repo.buscarPorId(colegioId);
    if (colegio === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe');
    }
    if (colegio.estado === EstadoColegio.PENDIENTE_ELIMINACION) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        409,
        'El colegio ya está pendiente de eliminación',
      );
    }
    if (confirmar.trim().toLowerCase() !== colegio.codigo.toLowerCase()) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        `Escribe el código «${colegio.codigo}» para confirmar la eliminación`,
      );
    }
    const ahora = new Date();
    const ok = await this.repo.marcarParaEliminacion(colegioId, ahora);
    if (!ok) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe');
    }
    const purga = new Date(ahora.getTime() + DIAS_RETENCION_ELIMINACION * 24 * 60 * 60 * 1000);
    await this.audit.registrar({
      accion: 'DELETE',
      entidad: 'colegios',
      entidadId: colegioId,
      metadata: {
        motivo: `Baja solicitada por ${actor}; se purga el ${purga.toISOString()}`,
        cambios: {
          estado: { antes: colegio.estado, despues: EstadoColegio.PENDIENTE_ELIMINACION },
          codigo: { antes: colegio.codigo, despues: null },
        },
      },
    });
    return {
      colegio: { id: colegioId, codigo: colegio.codigo },
      estado: 'PENDIENTE_ELIMINACION',
      eliminadoEn: ahora.toISOString(),
      purgaEn: purga.toISOString(),
    };
  }

  /** Deshace la baja si aún no venció la ventana de 30 días. */
  async restaurarColegio(colegioId: string, actor: string): Promise<RestaurarColegioPlataforma> {
    const colegio = await this.repo.buscarPorId(colegioId);
    if (colegio === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe');
    }
    if (colegio.estado !== EstadoColegio.PENDIENTE_ELIMINACION || colegio.eliminadoEn === null) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'El colegio no está pendiente de eliminación',
      );
    }
    const vence = colegio.eliminadoEn.getTime() + DIAS_RETENCION_ELIMINACION * 24 * 60 * 60 * 1000;
    if (Date.now() > vence) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        410,
        'La ventana de 30 días venció; el colegio se eliminará en la próxima purga',
      );
    }
    const ok = await this.repo.restaurarColegio(colegioId);
    if (!ok) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe');
    }
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'colegios',
      entidadId: colegioId,
      metadata: {
        motivo: `Baja revertida por ${actor}`,
        cambios: {
          estado: { antes: EstadoColegio.PENDIENTE_ELIMINACION, despues: EstadoColegio.ACTIVO },
        },
      },
    });
    return {
      colegio: { id: colegioId, codigo: colegio.codigo },
      estado: 'ACTIVO',
      restaurado: true,
    };
  }

  /** Entrega los datos del colegio en JSON (sin contraseñas ni sesiones). */
  async exportarColegio(colegioId: string, actor: string): Promise<ExportacionColegio> {
    const colegio = await this.repo.buscarPorId(colegioId);
    if (colegio === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe');
    }
    const datos = await this.repo.exportar(colegioId);
    if (datos === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'El colegio no existe');
    }
    await this.audit.registrar({
      accion: 'EXPORT',
      entidad: 'colegios',
      entidadId: colegioId,
      metadata: {
        motivo: `Exportación de datos solicitada por ${actor}`,
        cambios: { totales: { antes: null, despues: datos.totales } },
      },
    });
    return datos;
  }

  /**
   * Purga los colegios cuya ventana de 30 días venció. La llama el programador
   * (cada 24 h) y el endpoint manual de operaciones; es idempotente.
   */
  async purgarVencidos(actor: string): Promise<PurgaColegiosPlataforma> {
    const vencidos = await this.repo.listarVencidos(DIAS_RETENCION_ELIMINACION);
    const purgados: PurgaColegiosPlataforma['purgados'] = [];
    for (const colegio of vencidos) {
      try {
        const filas = await this.repo.purgarColegio(colegio.id);
        await this.audit.registrar({
          accion: 'DELETE',
          entidad: 'colegios',
          entidadId: colegio.id,
          metadata: {
            motivo: `Purga automática tras ${DIAS_RETENCION_ELIMINACION} días (${actor})`,
            cambios: {
              codigo: { antes: colegio.codigo, despues: null },
              filas: { antes: filas, despues: null },
            },
          },
        });
        purgados.push({ id: colegio.id, codigo: colegio.codigo, filas });
        this.logger.log(`Colegio ${colegio.codigo} purgado tras la ventana de retención`);
      } catch (err) {
        this.logger.error(
          `No se pudo purgar el colegio ${colegio.codigo}: ${(err as Error).message}`,
        );
      }
    }
    return { purgados };
  }

  /**
   * Actualiza el perfil del SUPER_ADMIN autenticado. Solo toca nombre, correo
   * y foto; nunca `usuario`, `rol`, `password_hash` ni `activo`.
   */
  async actualizarPerfil(
    auth: AuthContext,
    datos: ActualizarPerfilPlataformaDatos,
  ): Promise<PerfilPlataformaActualizado> {
    if (auth.tipo !== 'plataforma') {
      throw apiError(ErrorCodes.FORBIDDEN, 403, 'Ruta exclusiva del nivel plataforma');
    }
    const fotoUrl =
      datos.fotoDataUrl === undefined ? undefined : validarFotoPerfil(datos.fotoDataUrl);
    const existente = await this.repo.buscarPlataformaPorEmail(datos.email);
    if (existente !== null && existente.id !== auth.plataformaUsuario.id) {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ese correo ya está en uso.');
    }
    const perfil = await this.repo.actualizarPerfilPlataforma(auth.plataformaUsuario.id, {
      nombreCompleto: datos.nombreCompleto,
      email: datos.email,
      ...(fotoUrl !== undefined ? { fotoUrl } : {}),
    });
    if (perfil === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'No se encontró el perfil');
    }
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'plataforma_usuarios',
      entidadId: auth.plataformaUsuario.id,
      metadata: {
        motivo: `Perfil actualizado por ${auth.plataformaUsuario.email}`,
      },
    });
    return perfil;
  }
}
