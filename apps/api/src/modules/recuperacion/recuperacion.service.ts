/**
 * RecuperacionService — solicitudes de contraseña sin autoservicio.
 *
 * Decisión de seguridad: la ruta pública responde 202 en cuanto encola la
 * intención; la existencia de la cuenta se comprueba DESPUÉS, en un worker.
 * Así el tiempo de respuesta no delata si el usuario existe.
 */
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  esCodigoPlataforma,
  sufijoDeUsuario,
  type PasswordRestablecidaPorToken,
  type RestablecerConTokenRequest,
  type SolicitudRecuperacionAtendida,
  type SolicitudRecuperacionCreada,
  type SolicitudRecuperacionListado,
  type SolicitudRecuperacionRequest,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { PasswordService } from '../auth/password.service';
import { EnlacesRecuperacionService } from './enlaces-recuperacion.service';
import { RecuperacionRepository } from './recuperacion.repository';

export interface ActorRecuperacion {
  colegioId: string;
  usuarioId: string;
  esAdmin: boolean;
}

/** Cada cuánto se resuelven las filas RECIBIDAS que espera el worker. */
const INTERVALO_WORKER_MS = 1_500;
/** Ventana mínima entre solicitudes públicas del mismo identificador. */
const COOLDOWN_SOLICITUD_MS = 10 * 60_000;
/** Cada cuánto se borran solicitudes ya cerradas (no las pendientes). */
const INTERVALO_LIMPIEZA_MS = 10 * 60_000;
/** Retención de solicitudes cerradas antes de purgarlas. */
const RETENCION_SOLICITUDES_MS = 7 * 24 * 60 * 60_000;
/** Un reclamo sin resolver tras este tiempo se devuelve a la cola. */
const LEASE_RECLAMO_MS = 30 * 60_000;

@Injectable()
export class RecuperacionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecuperacionService.name);
  private temporizador: ReturnType<typeof setInterval> | null = null;
  private temporizadorLimpieza: ReturnType<typeof setInterval> | null = null;
  private procesando = false;

  constructor(
    private readonly repo: RecuperacionRepository,
    private readonly enlaces: EnlacesRecuperacionService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    // El worker es la garantía de que la respuesta pública ya salió: no se
    // resuelve la cuenta en la misma petición. También recupera filas si el
    // proceso se reinició entre el INSERT y la resolución.
    this.temporizador = setInterval(() => {
      void this.procesarRecibidas().catch((err: unknown) => {
        this.logger.error(
          `No se pudieron procesar solicitudes de recuperación: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
    }, INTERVALO_WORKER_MS);
    this.temporizador.unref?.();

    this.temporizadorLimpieza = setInterval(() => {
      void this.limpiarHistorial()
        .then((borradas) => {
          if (borradas > 0) {
            this.logger.log(`Solicitudes de recuperación purgadas: ${borradas}`);
          }
        })
        .catch((err: unknown) => {
          this.logger.error(
            `No se pudo limpiar el historial de recuperación: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
    }, INTERVALO_LIMPIEZA_MS);
    this.temporizadorLimpieza.unref?.();
  }

  onModuleDestroy(): void {
    if (this.temporizador !== null) clearInterval(this.temporizador);
    if (this.temporizadorLimpieza !== null) clearInterval(this.temporizadorLimpieza);
    this.temporizador = null;
    this.temporizadorLimpieza = null;
  }

  /**
   * Encola la intención y devuelve la respuesta genérica. No consulta
   * `usuarios`: si el colegio no existe o el identificador no corresponde a una
   * cuenta, el llamador recibe exactamente lo mismo.
   */
  async crear(dto: SolicitudRecuperacionRequest): Promise<SolicitudRecuperacionCreada> {
    const identificador = dto.usuario.trim().toLowerCase();
    const codigo = sufijoDeUsuario(identificador);
    if (codigo === null || esCodigoPlataforma(codigo)) return { recibida: true };

    try {
      const colegio = await this.repo.findColegioPorCodigo(codigo);
      // Solo colegios operativos. Un colegio suspendido o dado de baja no debe
      // generar tareas que el admin no pueda atender.
      if (colegio === null || colegio.estado !== 'ACTIVO') {
        return { recibida: true };
      }
      await this.repo.encolar(
        colegio.id,
        identificador,
        new Date(Date.now() - COOLDOWN_SOLICITUD_MS),
      );
    } catch (err) {
      // La respuesta pública no debe cambiar por un fallo de infraestructura:
      // se registra y se responde igual. La solicitud no quedó en la cola.
      this.logger.error(
        `No se pudo encolar una solicitud de recuperación: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    return { recibida: true };
  }

  /** Resuelve las filas RECIBIDAS: PENDIENTE si la cuenta existe, DESCARTADA si no. */
  async procesarRecibidas(limite = 50): Promise<number> {
    if (this.procesando) return 0;
    this.procesando = true;
    try {
      // Si una instancia murió a mitad del lote, sus reclamos vencidos vuelven
      // a RECIBIDA; los reclamos vigentes de otras instancias no se tocan.
      await this.repo.liberarReclamosVencidos(new Date(Date.now() - LEASE_RECLAMO_MS));
      const filas = await this.repo.reclamarRecibidas(limite);
      for (const fila of filas) {
        const usuario = await this.repo.buscarUsuario(fila.colegioId, fila.identificador);
        if (usuario === null) {
          await this.repo.marcarDescartada(fila.id, fila.colegioId);
          continue;
        }
        const ambito = usuario.esAdmin ? 'PLATAFORMA' : 'COLEGIO';
        if (usuario.emailContacto === null || usuario.emailContacto.trim() === '') {
          await this.repo.marcarPendiente(fila.id, fila.colegioId, usuario.id, ambito);
        } else {
          const enlace = await this.enlaces.crear({
            colegioId: fila.colegioId,
            usuarioId: usuario.id,
            usuario: usuario.usuario,
            emailContacto: usuario.emailContacto,
            solicitudId: fila.id,
          });
          if (enlace.enviado) {
            await this.repo.marcarEnviada(fila.id, fila.colegioId, usuario.id, ambito);
          } else {
            // Sin correo configurado o Resend falló: el enlace sigue vigente,
            // pero la tarea queda visible para entregarlo por la cola.
            await this.repo.marcarPendiente(fila.id, fila.colegioId, usuario.id, ambito);
          }
        }
        await this.audit.registrar({
          accion: 'CREATE',
          entidad: 'solicitudes_recuperacion',
          entidadId: fila.id,
          colegioId: fila.colegioId,
          metadata: { motivo: 'solicitud de recuperación recibida' },
        });
      }
      return filas.length;
    } finally {
      this.procesando = false;
    }
  }

  /** Purga solicitudes cerradas antiguas; no toca las pendientes ni las RECIBIDAS. */
  async limpiarHistorial(): Promise<number> {
    return this.repo.limpiarAntiguas(new Date(Date.now() - RETENCION_SOLICITUDES_MS));
  }

  /** Solo el admin del colegio ve la cola de tareas. */
  async listar(actor: ActorRecuperacion): Promise<SolicitudRecuperacionListado[]> {
    this.exigirAdmin(actor);
    const filas = await this.repo.listarPendientes(this.contexto(actor));
    return filas.flatMap((fila) =>
      fila.usuarioId === null
        ? []
        : [
            {
              id: fila.id,
              usuarioId: fila.usuarioId,
              usuario: fila.usuario,
              nombres: fila.nombres ?? '',
              apellidos: fila.apellidos ?? '',
              creadaEn: fila.creadaEn.toISOString(),
            },
          ],
    );
  }

  /** Genera un enlace mágico para una solicitud pendiente; nunca una temporal. */
  async restablecer(
    actor: ActorRecuperacion,
    solicitudId: string,
  ): Promise<SolicitudRecuperacionAtendida> {
    this.exigirAdmin(actor);
    const ctx = this.contexto(actor);
    const solicitud = await this.repo.findPendiente(ctx, solicitudId);
    if (solicitud === null || solicitud.usuarioId === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Solicitud no encontrada o ya atendida');
    }

    const enlace = await this.enlaces.crear({
      colegioId: actor.colegioId,
      usuarioId: solicitud.usuarioId,
      usuario: solicitud.usuario,
      emailContacto: solicitud.emailContacto,
      solicitudId,
      revocarSesiones: true,
      invalidarPassword: true,
    });
    await this.repo.marcarEnviada(solicitudId, actor.colegioId, solicitud.usuarioId, 'COLEGIO');
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'solicitudes_recuperacion',
      entidadId: solicitudId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'solicitud de recuperación atendida con enlace mágico' },
    });
    return enlace;
  }

  /**
   * Canje público del enlace. No requiere sesión: el token es la credencial de
   * un solo uso; al cambiar la clave se revocan todas las sesiones anteriores.
   */
  async restablecerConToken(
    dto: RestablecerConTokenRequest,
  ): Promise<PasswordRestablecidaPorToken> {
    // Validar primero evita pagar bcrypt 12 por tokens inventados o vencidos.
    // El canje posterior sigue siendo atómico y de un solo uso.
    if (!(await this.enlaces.esVigente(dto.token))) {
      throw apiError(ErrorCodes.INVALID_INPUT, 400, 'El enlace no es válido o ya expiró');
    }
    const passwordHash = await this.passwords.hash(dto.passwordNueva);
    let consumido;
    try {
      consumido = await this.enlaces.canjear(dto.token, passwordHash);
    } catch (err) {
      if (err instanceof Error && err.message === 'USUARIO_INACTIVO') {
        throw apiError(ErrorCodes.INVALID_INPUT, 400, 'El enlace no es válido o ya expiró');
      }
      throw err;
    }
    if (consumido === null) {
      throw apiError(ErrorCodes.INVALID_INPUT, 400, 'El enlace no es válido o ya expiró');
    }
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'usuarios',
      entidadId: consumido.usuarioId,
      colegioId: consumido.colegioId,
      metadata: { motivo: 'contraseña restablecida con enlace mágico' },
    });
    return { actualizada: true };
  }

  /** Descarta una solicitud sin tocar la cuenta. */
  async descartar(actor: ActorRecuperacion, solicitudId: string): Promise<{ id: string }> {
    this.exigirAdmin(actor);
    const cancelada = await this.repo.cancelar(this.contexto(actor), solicitudId);
    if (!cancelada) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'Solicitud no encontrada o ya atendida');
    }
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'solicitudes_recuperacion',
      entidadId: solicitudId,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'solicitud de recuperación descartada' },
    });
    return { id: solicitudId };
  }

  private contexto(actor: ActorRecuperacion): TenantContext {
    return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
  }

  private exigirAdmin(actor: ActorRecuperacion): void {
    if (!actor.esAdmin) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Solo el administrador del colegio puede gestionar solicitudes de acceso',
      );
    }
  }
}
