/**
 * AuthService — orquesta el ciclo de la sesión (login, logout, me, cambio
 * de contraseña). No conoce HTTP: recibe datos YA validados por el controller
 * y devuelve contratos de @eduplatform/types.
 */
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  EstadoColegio,
  paletaDelColegio,
  esCodigoPlataforma,
  sufijoDeUsuario,
  type CambioPassword,
  type ContextoColegioPublico,
  type LoginRequest,
  type LoginResponse,
  type MeResponse,
  type PlataformaLoginResponse,
} from '@eduplatform/types';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { platformTenantContext } from '../../shared/platform-context';
import {
  BLOQUEO_MINUTOS,
  hashSenuelo,
  MAX_INTENTOS_FALLIDOS,
  SESION_TTL_MS,
  SESION_TTL_RECORDAR_MS,
} from './auth.constants';
import { normalizarRolPlataforma, toLoginResponse, toMeResponse } from './auth.mapper';
import { AuthRepository, type ColegioPublicoRow } from './auth.repository';
import { ContextoCacheService } from './contexto-cache.service';
import { LoginAttemptsService } from './login-attempts.service';
import { PasswordService } from './password.service';
import { SessionTokenService } from './session-token.service';
import type { AuthContext, ColegioAuthContext, RequestMeta } from './auth.types';

/** Contexto tenant del usuario de colegio autenticado. */
function contextoDe(auth: ColegioAuthContext): TenantContext {
  return { colegioId: auth.colegio.id, isPlatformAdmin: false, userId: auth.usuario.id };
}

/** Normaliza el estado crudo de BD al enum del contrato. */
function normalizarEstadoColegio(valor: string): EstadoColegio {
  if (valor === EstadoColegio.SUSPENDIDO) return EstadoColegio.SUSPENDIDO;
  if (valor === EstadoColegio.PENDIENTE_ELIMINACION) return EstadoColegio.PENDIENTE_ELIMINACION;
  return EstadoColegio.ACTIVO;
}

/** Resultado del login: contrato + token/expiración para la cookie httpOnly. */
interface ResultadoLogin<T> {
  respuesta: T;
  token: string;
  expira: Date;
}

/** Limpieza de sesiones: cada 10 min, borra las vencidas/revocadas hace 7 días. */
const INTERVALO_LIMPIEZA_SESIONES_MS = 10 * 60_000;
const RETENCION_SESIONES_MS = 7 * 24 * 60 * 60_000;

@Injectable()
export class AuthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthService.name);
  private temporizadorSesiones: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly repo: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: SessionTokenService,
    private readonly audit: AuditService,
    private readonly contextoCache: ContextoCacheService,
    private readonly attempts: LoginAttemptsService,
  ) {}

  /**
   * Genera el hash señuelo al levantar el servicio, para que la primera
   * comparación contra un correo inexistente no pague su coste. Va sin `await`
   * a propósito: no debe retrasar el arranque.
   */
  onModuleInit(): void {
    void hashSenuelo();
    this.temporizadorSesiones = setInterval(() => {
      void this.limpiarSesionesAntiguas()
        .then((borradas) => {
          if (borradas > 0) {
            this.logger.log(`Sesiones antiguas purgadas: ${borradas}`);
          }
        })
        .catch((err: unknown) => {
          this.logger.error(
            `No se pudieron limpiar las sesiones antiguas: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
    }, INTERVALO_LIMPIEZA_SESIONES_MS);
    this.temporizadorSesiones.unref?.();
  }

  onModuleDestroy(): void {
    if (this.temporizadorSesiones !== null) clearInterval(this.temporizadorSesiones);
    this.temporizadorSesiones = null;
  }

  /** Purga sesiones que ya no pueden validar; la usa el temporizador y los tests. */
  async limpiarSesionesAntiguas(): Promise<number> {
    return this.repo.limpiarSesionesAntiguas(new Date(Date.now() - RETENCION_SESIONES_MS));
  }

  /** Branding público del colegio para la pantalla de login (sin sesión). */
  async contextoColegio(codigo: string): Promise<ContextoColegioPublico> {
    const clave = this.claveCodigo(codigo);
    const enCache = this.contextoCache.obtener(clave);
    if (enCache !== null) return enCache;

    const colegio = await this.repo.findColegioPublico(codigo);
    if (colegio === null) {
      throw apiError(ErrorCodes.NOT_FOUND, 404, 'No existe un colegio con ese código');
    }
    const contexto = this.aContextoPublico(colegio);
    this.contextoCache.guardar(clave, contexto);
    return contexto;
  }

  /** Convierte la fila de BD al contrato público (sin datos internos). */
  private aContextoPublico(colegio: ColegioPublicoRow): ContextoColegioPublico {
    return {
      codigo: colegio.codigo,
      nombre: colegio.nombre,
      codigoDane: colegio.codigoDane ?? '',
      logoUrl: colegio.logoUrl,
      primaryColor: colegio.primaryColor,
      secondaryColor: colegio.secondaryColor,
      tertiaryColor: colegio.tertiaryColor,
      palette: paletaDelColegio(colegio),
      municipio: colegio.municipio,
      departamento: colegio.departamento,
      estado: normalizarEstadoColegio(colegio.estado),
    };
  }

  private claveCodigo(codigo: string): string {
    return `codigo:${codigo.trim().toLowerCase()}`;
  }

  /**
   * Invalida la caché del contexto público de un colegio. Lo llamará el
   * módulo de colegios al editar (nombre, color, logo, estado): el cambio se
   * refleja en la siguiente carga, SIN esperar al TTL del caché.
   */
  invalidarContextoColegio(colegio: { codigo: string }): void {
    this.contextoCache.invalidar(this.claveCodigo(colegio.codigo));
  }

  /**
   * Login de usuario de colegio. El tenant se resuelve por el código que lleva
   * el identificador (`admin@juanaArias`); el host no participa.
   */
  async login(
    dto: LoginRequest,
    meta: RequestMeta,
  ): Promise<ResultadoLogin<LoginResponse | PlataformaLoginResponse>> {
    const codigo = sufijoDeUsuario(dto.usuario);
    // El código reservado `eduplatform` entra por el mismo formulario y crea
    // una sesión de plataforma, no de colegio.
    if (codigo !== null && esCodigoPlataforma(codigo)) {
      return this.loginPlataformaPorUsuario(dto, meta);
    }

    // El bloqueo por identificador se evalúa DESPUÉS de verificar la contraseña:
    // así el dueño de la cuenta puede entrar con su contraseña correcta aunque
    // un tercero haya agotado los intentos (B-02). Los intentos incorrectos
    // siguen limitados por el throttle por IP y por el contador de la BD.

    // El colegio sale **solo** del código que lleva el identificador
    // (`admin@juanaArias` → `juanaArias`). No hay pista `codigo` en el body:
    // R5 eliminó esa compatibilidad. `codigo` se resolvió arriba.
    const colegioPublico = codigo === null ? null : await this.repo.findColegioPublico(codigo);
    if (colegioPublico === null) {
      // Mismo coste que un colegio existente: sin este bcrypt señuelo, el
      // timing distinguía un código inexistente (R4 del modelo de amenazas).
      await this.passwords.verify(dto.password, await hashSenuelo());
      return this.rechazarLogin(dto, meta, {
        motivo: 'colegio inexistente',
        entidad: 'auth',
        auditar: false,
      });
    }
    if (
      colegioPublico.estado === EstadoColegio.SUSPENDIDO ||
      colegioPublico.estado === EstadoColegio.PENDIENTE_ELIMINACION
    ) {
      throw apiError(
        ErrorCodes.TENANT_INACTIVE,
        403,
        colegioPublico.estado === EstadoColegio.PENDIENTE_ELIMINACION
          ? 'El colegio está en proceso de eliminación. Contacta a soporte.'
          : 'El colegio está suspendido. Contacta a soporte.',
        { estado: colegioPublico.estado },
      );
    }

    const ctx: TenantContext = { colegioId: colegioPublico.id, isPlatformAdmin: false };
    const datos = await this.repo.findUsuarioYColegio(ctx, dto.usuario);
    if (datos === null) {
      // Comparación contra un hash señuelo: mismo coste que una cuenta real.
      await this.passwords.verify(dto.password, await hashSenuelo());
      return this.rechazarLogin(dto, meta, {
        motivo: 'usuario inexistente',
        entidad: 'auth',
        colegioId: ctx.colegioId,
        auditar: true,
      });
    }
    const { usuario, colegio } = datos;
    if (!usuario.activo) {
      // Misma respuesta que una clave errada: no revela que la cuenta existe.
      await this.passwords.verify(dto.password, await hashSenuelo());
      return this.rechazarLogin(dto, meta, {
        motivo: 'usuario desactivado',
        entidad: 'auth',
        colegioId: ctx.colegioId,
        usuarioId: usuario.id,
        auditar: true,
      });
    }
    const passwordOk = await this.passwords.verify(dto.password, usuario.passwordHash);
    if (!passwordOk) {
      const ahora = Date.now();
      // B-02: una contraseña incorrecta de una cuenta bloqueada se rechaza con
      // 423, pero una correcta ya pasó esta rama y puede iniciar sesión: el
      // bloqueo no puede dejar fuera al dueño de la cuenta. El throttle por IP
      // y el contador de la BD siguen frenando los intentos equivocados.
      const bloqueadoEnMemoria = this.attempts.estaBloqueado(dto.usuario);
      const bloqueadoEnBd =
        usuario.bloqueadoHasta !== null && usuario.bloqueadoHasta.getTime() > ahora;
      if (bloqueadoEnMemoria || bloqueadoEnBd) {
        await this.audit.registrar({
          accion: 'LOGIN_FAILED',
          entidad: 'auth',
          colegioId: ctx.colegioId,
          usuarioId: usuario.id,
          metadata: { ...meta, motivo: 'cuenta bloqueada' },
        });
        throw apiError(
          ErrorCodes.ACCOUNT_LOCKED,
          423,
          'Cuenta bloqueada temporalmente por intentos fallidos. Intenta de nuevo más tarde.',
        );
      }

      // Si el bloqueo anterior ya venció, la cuenta arranca de cero. Sin esto,
      // `intentosFallidos` se quedaba en 5 para siempre y UN solo fallo por
      // ventana volvía a bloquear: quien conociera el correo podía mantener la
      // cuenta cerrada indefinidamente, incluso con la contraseña correcta.
      const bloqueoVencido =
        usuario.bloqueadoHasta !== null && usuario.bloqueadoHasta.getTime() <= ahora;
      const intentos = (bloqueoVencido ? 0 : usuario.intentosFallidos) + 1;
      const bloqueadoHasta =
        intentos >= MAX_INTENTOS_FALLIDOS ? new Date(ahora + BLOQUEO_MINUTOS * 60_000) : null;
      await this.repo.registrarLoginFallido(ctx, usuario.id, intentos, bloqueadoHasta);
      this.attempts.registrarFallo(dto.usuario);
      await this.audit.registrar({
        accion: 'LOGIN_FAILED',
        entidad: 'auth',
        colegioId: ctx.colegioId,
        usuarioId: usuario.id,
        metadata: { ...meta, motivo: 'contraseña incorrecta' },
      });
      throw apiError(ErrorCodes.INVALID_CREDENTIALS, 401, 'Usuario o contraseña incorrectos');
    }

    await this.repo.registrarLoginExitoso(ctx, usuario.id);
    this.attempts.limpiar(dto.usuario);
    const token = this.tokens.generar();
    const expira = new Date(Date.now() + (dto.rememberMe ? SESION_TTL_RECORDAR_MS : SESION_TTL_MS));
    await this.repo.crearSesionUsuario(ctx, {
      usuarioId: usuario.id,
      tokenHash: this.tokens.hash(token),
      expiraEn: expira,
      recordar: dto.rememberMe === true,
      ...meta,
    });
    await this.audit.registrar({
      accion: 'LOGIN',
      entidad: 'auth',
      colegioId: ctx.colegioId,
      usuarioId: usuario.id,
      metadata: meta,
    });
    this.logger.log(`Login correcto: usuario ${usuario.id} (colegio ${ctx.colegioId})`);
    return {
      respuesta: toLoginResponse(usuario, colegio, this.tokens.csrf(token)),
      token,
      expira,
    };
  }

  /**
   * Cierre común de un login fallido: bloqueo en memoria, auditoría opcional,
   * contador y 401 genérico. Las ramas que ya pagaron bcrypt señuelo delegan
   * aquí para que no se desincronicen.
   */
  private async rechazarLogin(
    dto: LoginRequest,
    meta: RequestMeta,
    opciones: {
      motivo: string;
      entidad: 'auth' | 'auth.plataforma';
      colegioId?: string;
      usuarioId?: string;
      entidadId?: string;
      auditar: boolean;
    },
  ): Promise<never> {
    if (this.attempts.estaBloqueado(dto.usuario)) {
      throw apiError(
        ErrorCodes.ACCOUNT_LOCKED,
        423,
        'Cuenta bloqueada temporalmente por intentos fallidos. Intenta de nuevo más tarde.',
      );
    }
    if (opciones.auditar) {
      await this.audit.registrar({
        accion: 'LOGIN_FAILED',
        entidad: opciones.entidad,
        ...(opciones.entidadId !== undefined ? { entidadId: opciones.entidadId } : {}),
        ...(opciones.colegioId !== undefined ? { colegioId: opciones.colegioId } : {}),
        ...(opciones.usuarioId !== undefined ? { usuarioId: opciones.usuarioId } : {}),
        metadata: { ...meta, motivo: opciones.motivo },
      });
    }
    this.attempts.registrarFallo(dto.usuario);
    throw apiError(ErrorCodes.INVALID_CREDENTIALS, 401, 'Usuario o contraseña incorrectos');
  }

  /**
   * Login del nivel plataforma por el MISMO formulario: `usuario@eduplatform`.
   * Mismo anti-enumeración y bloqueo que el login de colegio; crea una sesión
   * de plataforma (sin colegio) y devuelve `tipo: 'plataforma'`.
   */
  async loginPlataformaPorUsuario(
    dto: LoginRequest,
    meta: RequestMeta,
  ): Promise<ResultadoLogin<PlataformaLoginResponse>> {
    const posicion = dto.usuario.lastIndexOf('@');
    if (posicion <= 0) {
      throw apiError(ErrorCodes.INVALID_CREDENTIALS, 401, 'Usuario o contraseña incorrectos');
    }
    const usuario = dto.usuario.slice(0, posicion).trim().toLowerCase();
    const ctx = platformTenantContext();
    const plataformaUsuario = await this.repo.findPlataformaUsuarioPorUsuario(ctx, usuario);

    if (plataformaUsuario === null || !plataformaUsuario.activo) {
      await this.passwords.verify(dto.password, await hashSenuelo());
      // B-02: el bloqueo por identificador no debe impedir que el dueño entre
      // con su contraseña; aquí no hay hash real contra el que comparar, así
      // que un identificador inexistente sigue devolviendo 423 al insistir.
      return this.rechazarLogin(dto, meta, {
        motivo: 'usuario de plataforma inexistente o inactivo',
        entidad: 'auth.plataforma',
        auditar: true,
      });
    }

    const passwordOk = await this.passwords.verify(dto.password, plataformaUsuario.passwordHash);
    if (!passwordOk) {
      return this.rechazarLogin(dto, meta, {
        motivo: 'contraseña incorrecta',
        entidad: 'auth.plataforma',
        entidadId: plataformaUsuario.id,
        auditar: true,
      });
    }

    this.attempts.limpiar(dto.usuario);
    const rol = normalizarRolPlataforma(plataformaUsuario.rol);
    if (rol === null) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Esta cuenta no tiene un rol de plataforma válido. Contacta a soporte.',
      );
    }
    const token = this.tokens.generar();
    // La plataforma no admite «recordarme»: da acceso a todos los colegios y
    // no debe quedar una cookie persistente. Se ignora el flag del cliente y la
    // sesión siempre usa el TTL normal.
    const expira = new Date(Date.now() + SESION_TTL_MS);
    await this.repo.crearSesionPlataforma(ctx, {
      plataformaUsuarioId: plataformaUsuario.id,
      tokenHash: this.tokens.hash(token),
      expiraEn: expira,
      ...meta,
    });
    await this.audit.registrar({
      accion: 'LOGIN',
      entidad: 'auth.plataforma',
      entidadId: plataformaUsuario.id,
      metadata: meta,
    });
    return {
      respuesta: {
        tipo: 'plataforma',
        plataformaUsuario: {
          id: plataformaUsuario.id,
          usuario: plataformaUsuario.usuario,
          email: plataformaUsuario.email,
          nombreCompleto: plataformaUsuario.nombreCompleto,
          rol,
          debeCambiarPassword: plataformaUsuario.debeCambiarPassword,
          fotoUrl: plataformaUsuario.fotoUrl,
        },
        csrfToken: this.tokens.csrf(token),
      },
      token,
      expira,
    };
  }

  /** Datos de la sesión activa (el contexto ya está cargado por el guard). */
  me(auth: AuthContext): MeResponse {
    return toMeResponse(auth);
  }

  /** Cierra la sesión: la revoca en BD y audita. */
  async logout(auth: AuthContext, meta: RequestMeta): Promise<void> {
    if (auth.tipo === 'colegio') {
      await this.repo.revocarSesionColegio(contextoDe(auth), auth.sesionId);
      await this.audit.registrar({
        accion: 'LOGOUT',
        entidad: 'auth',
        colegioId: auth.colegio.id,
        usuarioId: auth.usuario.id,
        metadata: meta,
      });
      return;
    }
    await this.repo.revocarSesionPlataforma(platformTenantContext(), auth.sesionId);
    await this.audit.registrar({
      accion: 'LOGOUT',
      entidad: 'auth.plataforma',
      entidadId: auth.plataformaUsuario.id,
      metadata: meta,
    });
  }

  /**
   * Cambio de contraseña. La actual es OBLIGATORIA en el flujo normal, pero no
   * en el primer login forzado (`debeCambiarPassword = true`): la temporal se
   * acaba de usar para entrar y volver a pedirla sería redundante. En ambos
   * casos se revocan las demás sesiones activas por seguridad.
   */
  async cambiarPassword(auth: AuthContext, dto: CambioPassword): Promise<void> {
    if (auth.tipo === 'plataforma') {
      const plataforma = auth.plataformaUsuario;
      const ctx = platformTenantContext();
      const fila = await this.repo.findPlataformaUsuarioPorId(ctx, plataforma.id);
      if (fila === null) {
        throw apiError(ErrorCodes.UNAUTHORIZED, 401, 'Sesión inválida');
      }
      // La bandera de la BD es la fuente de verdad: una sesión vieja no puede
      // saltarse la comprobación después de que el flag ya se limpió.
      if (!fila.debeCambiarPassword && dto.passwordActual === undefined) {
        throw apiError(
          ErrorCodes.VALIDATION_ERROR,
          400,
          'Escribe tu contraseña actual para cambiarla',
        );
      }
      if (dto.passwordActual !== undefined) {
        const actualOk = await this.passwords.verify(dto.passwordActual, fila.passwordHash);
        if (!actualOk) {
          throw apiError(
            ErrorCodes.INVALID_CREDENTIALS,
            401,
            'La contraseña actual no es correcta',
          );
        }
      }
      const passwordHash = await this.passwords.hash(dto.passwordNueva);
      await this.repo.actualizarPasswordPlataforma(ctx, plataforma.id, passwordHash, auth.sesionId);
      await this.audit.registrar({
        accion: 'UPDATE',
        entidad: 'plataforma_usuarios',
        entidadId: plataforma.id,
        metadata: { motivo: 'cambio de contraseña' },
      });
      return;
    }
    const ctx = contextoDe(auth);
    const usuario = await this.repo.findUsuarioPorId(ctx, auth.usuario.id);
    if (usuario === null) {
      throw apiError(ErrorCodes.UNAUTHORIZED, 401, 'Sesión inválida');
    }
    if (!usuario.debeCambiarPassword && dto.passwordActual === undefined) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'Escribe tu contraseña actual para cambiarla',
      );
    }
    if (dto.passwordActual !== undefined) {
      const actualOk = await this.passwords.verify(dto.passwordActual, usuario.passwordHash);
      if (!actualOk) {
        throw apiError(ErrorCodes.INVALID_CREDENTIALS, 401, 'La contraseña actual no es correcta');
      }
    }

    const passwordHash = await this.passwords.hash(dto.passwordNueva);
    await this.repo.actualizarPassword(ctx, auth.usuario.id, passwordHash, auth.sesionId);
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'usuarios',
      entidadId: auth.usuario.id,
      colegioId: auth.colegio.id,
      usuarioId: auth.usuario.id,
      metadata: { motivo: 'cambio de contraseña' },
    });
  }
}
