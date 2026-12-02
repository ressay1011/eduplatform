/**
 * UsuariosService — reglas del módulo Usuarios (personal del colegio).
 *
 * Decisiones:
 *  - Solo un admin puede crear/editar a otro admin.
 *  - Nunca se puede desactivar la propia cuenta ni dejar el colegio sin admin.
 *  - El acceso es con usuario@codigo; el correo de contacto es opcional.
 *  - Al crear una cuenta se devuelve una temporal UNA sola vez; el reset
 *    genera un enlace mágico y no una contraseña temporal.
 *  - Toda acción sensible se audita (Ley 1581 / AGENTS.md).
 */
import { Injectable, Logger } from '@nestjs/common';
import type { TenantContext } from '@eduplatform/database';
import {
  ErrorCodes,
  esParteLocalUsuarioValida,
  parteLocalDeUsuario,
  USUARIO_LARGO_MAX,
  type ActualizarUsuarioRequest,
  type CrearUsuarioRequest,
  type EstablecerPermisosRequest,
  type ListaUsuarios,
  type ListarUsuariosQuery,
  type PasswordRestablecida,
  type PermisoCatalogoItem,
  type TipoDocumento,
  type UsuarioCreado,
  type UsuarioListado,
} from '@eduplatform/types';
import { randomInt } from 'node:crypto';
import { apiError } from '../../shared/api-error';
import { AuditService } from '../../shared/audit.service';
import { esViolacionUnica } from '../../shared/pg-errors';
import { RolesRepository } from '../roles/roles.repository';
import { LoginAttemptsService } from '../auth/login-attempts.service';
import { PasswordService } from '../auth/password.service';
import { EnlacesRecuperacionService } from '../recuperacion/enlaces-recuperacion.service';
import { UsuariosRepository, type UsuarioRow } from './usuarios.repository';

/** Identidad del actor (usuario del colegio autenticado). */
export interface ActorUsuarios {
  colegioId: string;
  usuarioId: string;
  esAdmin: boolean;
}

@Injectable()
export class UsuariosService {
  private readonly logger = new Logger(UsuariosService.name);

  constructor(
    private readonly repo: UsuariosRepository,
    private readonly enlaces: EnlacesRecuperacionService,
    private readonly roles: RolesRepository,
    private readonly passwords: PasswordService,
    private readonly attempts: LoginAttemptsService,
    private readonly audit: AuditService,
  ) {}

  private contexto(actor: ActorUsuarios): TenantContext {
    return { colegioId: actor.colegioId, isPlatformAdmin: false, userId: actor.usuarioId };
  }

  /**
   * Completa el identificador con el código del colegio cuando el cliente no lo
   * escribe (`juan` → `juan@juanaArias`). El código es lo que resuelve el
   * colegio en el login; sin él la cuenta no podría entrar.
   */
  private async completarUsuario(ctx: TenantContext, usuario: string): Promise<string> {
    const codigo = await this.repo.codigoColegio(ctx);
    if (codigo === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Colegio no encontrado');

    const completo = usuario.includes('@') ? usuario : `${usuario}@${codigo}`;

    // El sufijo ES el código del colegio: el login resuelve el colegio por lo
    // que va después de la última `@`, así que cualquier otro valor (un correo,
    // otro colegio) crea una cuenta que nunca podrá entrar: 201 con contraseña
    // temporal y 401 al usarla.
    if (usuario.includes('@')) {
      const sufijo = usuario.slice(usuario.lastIndexOf('@') + 1);
      if (sufijo.toLowerCase() !== codigo.toLowerCase()) {
        throw apiError(
          ErrorCodes.VALIDATION_ERROR,
          400,
          `El usuario debe terminar en @${codigo}. Escríbelo sin @ para completarlo automáticamente.`,
        );
      }
    }

    // El esquema ya acota la parte local, pero el sufijo se añade aquí: hay
    // que comprobar el compuesto para no crear una cuenta que el login luego
    // rechace por longitud.
    if (!esParteLocalUsuarioValida(parteLocalDeUsuario(completo))) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'La parte del usuario antes de @ debe tener entre 3 y 24 caracteres',
      );
    }
    if (completo.length > USUARIO_LARGO_MAX) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        `El usuario completo no puede superar ${USUARIO_LARGO_MAX} caracteres`,
      );
    }
    return completo;
  }

  /** Listado paginado con búsqueda y permisos de cada usuario. */
  async listar(actor: ActorUsuarios, filtros: ListarUsuariosQuery): Promise<ListaUsuarios> {
    const contexto = this.contexto(actor);
    const normalizados = {
      ...filtros,
      page: filtros.page ?? 1,
      limit: filtros.limit ?? 20,
      estado: filtros.estado ?? 'todos',
    } as const;

    const { filas, total } = await this.repo.listar(contexto, normalizados);
    const permisos = await this.repo.permisosPorUsuario(
      contexto,
      filas.map((fila) => fila.id),
    );
    const roles = await this.roles.listar(contexto);
    const rolPorId = new Map(roles.map((rol) => [rol.id, rol.nombre]));
    const sedes = await this.repo.sedesPorUsuario(
      contexto,
      filas.map((fila) => fila.id),
    );
    return {
      items: filas.map((fila) =>
        this.aListado(fila, permisos.get(fila.id) ?? [], rolPorId, sedes.get(fila.id) ?? []),
      ),
      total,
      page: normalizados.page,
      limit: normalizados.limit,
    };
  }

  /** Catálogo completo de permisos (para el editor de la UI). */
  async catalogo(actor: ActorUsuarios): Promise<PermisoCatalogoItem[]> {
    return this.repo.catalogoPermisos(this.contexto(actor));
  }

  async detalle(actor: ActorUsuarios, id: string): Promise<UsuarioListado> {
    const contexto = this.contexto(actor);
    const fila = await this.repo.findPorId(contexto, id);
    if (fila === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Usuario no encontrado');
    const permisos = await this.repo.permisosPorUsuario(contexto, [fila.id]);
    const roles = await this.roles.listar(contexto);
    const rolPorId = new Map(roles.map((rol) => [rol.id, rol.nombre]));
    const sedes = await this.repo.sedesPorUsuario(contexto, [fila.id]);
    return this.aListado(fila, permisos.get(fila.id) ?? [], rolPorId, sedes.get(fila.id) ?? []);
  }

  /** Crea la cuenta con contraseña temporal y permisos iniciales. */
  async crear(actor: ActorUsuarios, dto: CrearUsuarioRequest): Promise<UsuarioCreado> {
    const contexto = this.contexto(actor);
    // La cuenta del admin es única y la crea la plataforma. El colegio solo
    // crea usuarios normales; los "pseudoadmins" se hacen con un rol que tenga
    // todos los permisos, sin tocar `es_admin`.
    if (dto.esAdmin === true) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'El administrador del colegio solo se crea desde la plataforma',
      );
    }

    const usuario = await this.completarUsuario(contexto, dto.usuario);
    if (await this.repo.existeUsuario(contexto, usuario)) {
      throw apiError(
        ErrorCodes.ALREADY_EXISTS,
        409,
        'Ya existe un usuario con ese nombre de usuario',
      );
    }
    if (
      (await this.repo.findPorDocumento(contexto, dto.tipoDocumento, dto.numeroDocumento)) !== null
    ) {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ya existe un usuario con ese documento');
    }
    await this.validarPermisos(contexto, dto.permisos ?? []);
    const rolId = dto.rolId ?? null;
    if (!actor.esAdmin && (rolId !== null || (dto.permisos ?? []).length > 0)) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Solo el administrador del colegio puede asignar roles o permisos',
      );
    }
    if (rolId !== null && (await this.repo.findRol(contexto, rolId)) === null) {
      throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'El rol indicado no existe en el colegio');
    }
    await this.validarSedes(contexto, dto.alcance ?? 'TODAS', dto.sedesIds ?? []);

    const passwordTemporal = this.generarPasswordTemporal();
    const passwordHash = await this.passwords.hash(passwordTemporal);

    let creado: UsuarioRow;
    try {
      creado = await this.repo.crear(contexto, {
        usuario,
        emailContacto: dto.emailContacto ?? null,
        passwordHash,
        nombres: dto.nombres,
        apellidos: dto.apellidos,
        tipoDocumento: dto.tipoDocumento,
        numeroDocumento: dto.numeroDocumento,
        esAdmin: false,
        rolId,
        alcance: dto.alcance ?? 'TODAS',
      });
    } catch (err) {
      this.rechazarDuplicado(err);
      throw err;
    }

    // El rol es la fuente de permisos: se proyectan a `usuarios_permisos`.
    // Si no hay rol (cuenta antigua) se aceptan permisos individuales.
    let permisos: string[];
    if (rolId !== null) {
      await this.roles.sincronizarProyeccion(contexto, rolId, actor.usuarioId);
      permisos = await this.permisosDeUsuario(contexto, creado);
    } else {
      permisos = await this.repo.reemplazarPermisos(
        contexto,
        creado.id,
        dto.permisos ?? [],
        actor.usuarioId,
      );
    }
    await this.repo.reemplazarSedes(contexto, creado.id, dto.sedesIds ?? []);

    await this.audit.registrar({
      accion: 'CREATE',
      entidad: 'usuarios',
      entidadId: creado.id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: {
        motivo: 'usuario creado',
        cambios: {
          usuario: { antes: null, despues: creado.usuario },
          esAdmin: { antes: null, despues: creado.esAdmin },
        },
      },
    });
    this.logger.log(`Usuario creado: ${creado.id} (colegio ${actor.colegioId})`);

    return {
      usuario: this.aListado(
        creado,
        permisos,
        await this.mapaRoles(contexto),
        await this.sedesDe(contexto, creado.id),
      ),
      passwordTemporal,
    };
  }

  /** Edita datos personales y/o activa-desactiva la cuenta. */
  async actualizar(
    actor: ActorUsuarios,
    id: string,
    dto: ActualizarUsuarioRequest,
  ): Promise<UsuarioListado> {
    const contexto = this.contexto(actor);
    const actual = await this.repo.findPorId(contexto, id);
    if (actual === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Usuario no encontrado');
    if (actual.esAdmin && !actor.esAdmin) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Solo un administrador puede editar a otro administrador',
      );
    }

    // El admin necesita un correo real para recibir enlaces de recuperación.
    if (actual.esAdmin && dto.emailContacto === null) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'El administrador debe tener un correo de contacto para recuperar el acceso',
      );
    }

    if (dto.activo === false) {
      if (actual.id === actor.usuarioId) {
        throw apiError(ErrorCodes.INVALID_INPUT, 400, 'No puedes desactivar tu propia cuenta');
      }
      if (actual.esAdmin && (await this.repo.cuentaAdminsActivos(contexto)) <= 1) {
        throw apiError(
          ErrorCodes.FORBIDDEN,
          403,
          'Debe quedar al menos un administrador activo en el colegio',
        );
      }
    }

    // Si el cliente cambia el identificador sin sufijo, se completa con el código.
    const usuarioFinal =
      dto.usuario === undefined || dto.usuario === actual.usuario
        ? undefined
        : await this.completarUsuario(contexto, dto.usuario);
    if (usuarioFinal !== undefined && usuarioFinal !== actual.usuario) {
      // El identificador es el login. Solo el propio admin puede cambiar SU
      // parte local; el código del colegio (el sufijo) nunca se toca.
      if (!actor.esAdmin || actual.id !== actor.usuarioId) {
        throw apiError(
          ErrorCodes.FORBIDDEN,
          403,
          'Solo puedes cambiar tu propio nombre de usuario',
        );
      }
      if (dto.passwordActual === undefined) {
        throw apiError(
          ErrorCodes.VALIDATION_ERROR,
          400,
          'Escribe tu contraseña actual para cambiar el nombre de usuario',
        );
      }
      const hashActual = await this.repo.passwordHashDe(contexto, actual.id);
      const actualOk =
        hashActual !== null && (await this.passwords.verify(dto.passwordActual, hashActual));
      if (!actualOk) {
        throw apiError(ErrorCodes.INVALID_CREDENTIALS, 401, 'La contraseña actual no es correcta');
      }
      if (await this.repo.existeUsuario(contexto, usuarioFinal, id)) {
        throw apiError(
          ErrorCodes.ALREADY_EXISTS,
          409,
          'Ya existe un usuario con ese nombre de usuario',
        );
      }
    }

    if (dto.tipoDocumento !== undefined || dto.numeroDocumento !== undefined) {
      const tipo = dto.tipoDocumento ?? actual.tipoDocumento;
      const numero = dto.numeroDocumento ?? actual.numeroDocumento;
      // Un usuario puede estar sin documento (se completa después): nada que comparar.
      const existente =
        tipo === null || numero === null
          ? null
          : await this.repo.findPorDocumento(contexto, tipo, numero);
      if (existente !== null && existente.id !== id) {
        throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ya existe un usuario con ese documento');
      }
    }

    if (dto.rolId !== undefined) {
      if (!actor.esAdmin) {
        throw apiError(
          ErrorCodes.FORBIDDEN,
          403,
          'Solo el administrador del colegio cambia el rol',
        );
      }
      if (dto.rolId !== null && (await this.repo.findRol(contexto, dto.rolId)) === null) {
        throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'El rol indicado no existe en el colegio');
      }
    }
    if (dto.alcance !== undefined || dto.sedesIds !== undefined) {
      await this.validarSedes(contexto, dto.alcance ?? actual.alcance, dto.sedesIds ?? []);
    }

    let fila: UsuarioRow | null;
    const { passwordActual: _passwordActual, ...datosActualizar } = dto;
    try {
      fila = await this.repo.actualizar(
        contexto,
        id,
        usuarioFinal === undefined
          ? datosActualizar
          : { ...datosActualizar, usuario: usuarioFinal },
      );
    } catch (err) {
      this.rechazarDuplicado(err);
      throw err;
    }
    if (fila === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Usuario no encontrado');

    // Reactivar es devolverle la cuenta: si estaba bloqueado por intentos
    // fallidos, el bloqueo en memoria seguiría dando 423 aunque la BD esté
    // limpia.
    if (dto.activo === true && !actual.activo) {
      this.attempts.limpiar(fila.usuario);
    }

    if (dto.rolId !== undefined) {
      if (dto.rolId === null) {
        await this.repo.reemplazarPermisos(contexto, id, [], actor.usuarioId);
      } else {
        await this.roles.sincronizarProyeccion(contexto, dto.rolId, actor.usuarioId);
      }
    }
    if (dto.alcance !== undefined || dto.sedesIds !== undefined) {
      const alcanceFinal = dto.alcance ?? fila.alcance;
      await this.repo.reemplazarSedes(
        contexto,
        id,
        alcanceFinal === 'ESPECIFICAS' ? (dto.sedesIds ?? []) : [],
      );
    }

    const motivo =
      usuarioFinal !== undefined && usuarioFinal !== actual.usuario
        ? 'cambio de usuario del administrador'
        : 'datos del usuario actualizados';
    const cambios = Object.fromEntries(
      Object.entries(datosActualizar).map(([campo, despues]) => [
        campo,
        { antes: (actual as unknown as Record<string, unknown>)[campo] ?? null, despues },
      ]),
    ) as Record<string, { antes: unknown; despues: unknown }>;
    if (usuarioFinal !== undefined && usuarioFinal !== actual.usuario) {
      // El PATCH puede recibir solo la parte local; el log guarda el handle
      // completo con el código, que es lo que realmente identifica el login.
      cambios['usuario'] = { antes: actual.usuario, despues: usuarioFinal };
    }
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'usuarios',
      entidadId: id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: {
        motivo,
        cambios,
      },
    });

    const permisos = await this.repo.permisosPorUsuario(contexto, [id]);
    const roles = await this.roles.listar(contexto);
    const rolPorId = new Map(roles.map((rol) => [rol.id, rol.nombre]));
    const sedes = await this.repo.sedesPorUsuario(contexto, [id]);
    return this.aListado(fila, permisos.get(id) ?? [], rolPorId, sedes.get(id) ?? []);
  }

  /** Reemplaza los permisos del usuario (el admin no los necesita). */
  async establecerPermisos(
    actor: ActorUsuarios,
    id: string,
    dto: EstablecerPermisosRequest,
  ): Promise<UsuarioListado> {
    const contexto = this.contexto(actor);
    const actual = await this.repo.findPorId(contexto, id);
    if (actual === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Usuario no encontrado');
    if (actual.esAdmin) {
      throw apiError(
        ErrorCodes.INVALID_INPUT,
        400,
        'El administrador del colegio tiene todos los permisos; no requiere asignación',
      );
    }
    // S2 del informe: asignar permisos es potestad exclusiva del admin, y
    // nadie puede conceder algo que no tiene (regla de subconjunto).
    if (!actor.esAdmin) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Solo el administrador del colegio puede asignar permisos',
      );
    }
    await this.validarPermisos(contexto, dto.permisos);

    const aplicados = await this.repo.reemplazarPermisos(
      contexto,
      id,
      dto.permisos,
      actor.usuarioId,
    );
    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'usuarios',
      entidadId: id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: { motivo: 'permisos actualizados' },
    });
    return this.aListado(actual, aplicados);
  }

  /** Emite un enlace mágico de recuperación; nunca una contraseña temporal. */
  async resetearPassword(actor: ActorUsuarios, id: string): Promise<PasswordRestablecida> {
    const contexto = this.contexto(actor);
    const actual = await this.repo.findPorId(contexto, id);
    if (actual === null) throw apiError(ErrorCodes.NOT_FOUND, 404, 'Usuario no encontrado');
    if (actual.id === actor.usuarioId) {
      throw apiError(
        ErrorCodes.INVALID_INPUT,
        400,
        'Para tu propia cuenta usa la opción "Cambiar contraseña"',
      );
    }
    if (actual.esAdmin && !actor.esAdmin) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Solo un administrador puede resetear a otro administrador',
      );
    }
    // Resetear la contraseña equivale a poder entrar como esa persona: se
    // reserva al administrador del colegio, igual que asignar roles o permisos.
    if (!actor.esAdmin) {
      throw apiError(
        ErrorCodes.FORBIDDEN,
        403,
        'Solo el administrador del colegio puede restablecer contraseñas',
      );
    }

    const enlace = await this.enlaces.crear({
      colegioId: actor.colegioId,
      usuarioId: actual.id,
      usuario: actual.usuario,
      emailContacto: actual.emailContacto,
      revocarSesiones: true,
      invalidarPassword: true,
    });
    // Si el enlace se envía por correo, el usuario entra sin pasar por la cola;
    // si no hay correo, la UI muestra el enlace para entregarlo manualmente.
    this.attempts.limpiar(actual.usuario);

    await this.audit.registrar({
      accion: 'UPDATE',
      entidad: 'usuarios',
      entidadId: id,
      colegioId: actor.colegioId,
      usuarioId: actor.usuarioId,
      metadata: {
        motivo: 'enlace mágico de recuperación generado por admin',
        cambios: { enviado: { antes: null, despues: enlace.enviado } },
      },
    });
    return enlace;
  }

  // ------------------------------------------------------------------
  // Reglas y utilidades
  // ------------------------------------------------------------------

  /** Todos los códigos deben existir en el catálogo (evita permisos fantasma). */
  private async validarPermisos(
    contexto: TenantContext,
    codigos: readonly string[],
  ): Promise<void> {
    if (codigos.length === 0) return;
    const catalogo = await this.repo.catalogoPermisos(contexto);
    const validos = new Set(catalogo.map((item) => item.codigo));
    const desconocidos = codigos.filter((codigo) => !validos.has(codigo));
    if (desconocidos.length > 0) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'Hay permisos que no existen en el catálogo',
        {
          permisos: desconocidos,
        },
      );
    }
  }

  /** Todas las sedes recibidas deben existir en el colegio. */
  private async validarSedes(
    contexto: TenantContext,
    alcance: 'TODAS' | 'ESPECIFICAS',
    sedesIds: readonly string[],
  ): Promise<void> {
    if (alcance === 'TODAS') return;
    if (sedesIds.length === 0) {
      throw apiError(
        ErrorCodes.VALIDATION_ERROR,
        400,
        'Elige al menos una sede para el alcance específico',
      );
    }
    const disponibles = new Set((await this.repo.sedesDelColegio(contexto)).map((sede) => sede.id));
    const ajenas = sedesIds.filter((sedeId) => !disponibles.has(sedeId));
    if (ajenas.length > 0) {
      throw apiError(ErrorCodes.VALIDATION_ERROR, 400, 'Hay sedes que no pertenecen al colegio', {
        sedes: ajenas,
      });
    }
  }

  /** Códigos proyectados en `usuarios_permisos` para una fila concreta. */
  private async permisosDeUsuario(ctx: TenantContext, fila: UsuarioRow): Promise<string[]> {
    const permisos = await this.repo.permisosPorUsuario(ctx, [fila.id]);
    return permisos.get(fila.id) ?? [];
  }

  /** Mapa id→nombre de los roles del colegio (para las respuestas). */
  private async mapaRoles(ctx: TenantContext): Promise<Map<string, string>> {
    const roles = await this.roles.listar(ctx);
    return new Map(roles.map((rol) => [rol.id, rol.nombre]));
  }

  /** Sedes asignadas a una persona, con nombre (alcance ESPECIFICAS). */
  private async sedesDe(
    ctx: TenantContext,
    usuarioId: string,
  ): Promise<{ id: string; nombre: string }[]> {
    const mapa = await this.repo.sedesPorUsuario(ctx, [usuarioId]);
    return mapa.get(usuarioId) ?? [];
  }

  /** Contraseña temporal legible: 12 caracteres con mayúscula, minúscula, dígito y símbolo. */
  private generarPasswordTemporal(): string {
    const mayusculas = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const minusculas = 'abcdefghijkmnopqrstuvwxyz';
    const digitos = '23456789';
    const simbolos = '!@#$%&*';
    const todos = mayusculas + minusculas + digitos;
    const elegir = (conjunto: string): string => conjunto[randomInt(conjunto.length)] ?? 'x';

    const caracteres = [elegir(mayusculas), elegir(minusculas), elegir(digitos), elegir(simbolos)];
    while (caracteres.length < 12) caracteres.push(elegir(todos));

    // Mezcla Fisher-Yates para que los obligatorios no queden al inicio.
    for (let i = caracteres.length - 1; i > 0; i -= 1) {
      const j = randomInt(i + 1);
      const temporal = caracteres[i] ?? 'x';
      caracteres[i] = caracteres[j] ?? 'x';
      caracteres[j] = temporal;
    }
    return caracteres.join('');
  }

  /** Traduce la violación UNIQUE de Postgres a un 409 del contrato. */
  private rechazarDuplicado(err: unknown): void {
    if (esViolacionUnica(err)) {
      throw apiError(ErrorCodes.ALREADY_EXISTS, 409, 'Ya existe un usuario con esos datos');
    }
  }

  private aListado(
    fila: UsuarioRow,
    permisos: string[],
    rolPorId: Map<string, string> = new Map(),
    sedes: { id: string; nombre: string }[] = [],
  ): UsuarioListado {
    return {
      id: fila.id,
      nombres: fila.nombres ?? '',
      apellidos: fila.apellidos ?? '',
      usuario: fila.usuario,
      emailContacto: fila.emailContacto,
      tipoDocumento: fila.tipoDocumento as TipoDocumento,
      numeroDocumento: fila.numeroDocumento ?? '',
      esAdmin: fila.esAdmin,
      activo: fila.activo,
      debeCambiarPassword: fila.debeCambiarPassword,
      ultimoAcceso: fila.ultimoAcceso === null ? null : fila.ultimoAcceso.toISOString(),
      permisos: [...permisos].sort((a, b) => a.localeCompare(b)),
      rolId: fila.rolId,
      rolNombre: fila.rolId === null ? null : (rolPorId.get(fila.rolId) ?? null),
      alcance: fila.alcance,
      sedes,
    };
  }
}
