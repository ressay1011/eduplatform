/**
 * PlataformaRepository — consultas del nivel plataforma (cross-tenant).
 *
 * Corre siempre con `platformTenantContext()`: la política RLS de plataforma
 * (`app.is_platform_admin`) deja ver los colegios y sus admins, y nada más se
 * selecciona aquí. Las escrituras van en la misma transacción que el alta.
 */
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import {
  colegios,
  plataformaUsuarios,
  sesiones,
  usuarios,
  withTenant,
  type Database,
  type TenantContext,
} from '@eduplatform/database';
import { EstadoColegio, type ExportacionColegio } from '@eduplatform/types';
import { DATABASE } from '../../shared/database.module';
import { platformTenantContext } from '../../shared/platform-context';

export interface FilaColegioAdmin {
  colegioId: string;
  codigo: string;
  nombre: string;
  estado: string;
  /** Fecha de solicitud de baja (deleted_at), null si no aplica. */
  eliminadoEn: Date | null;
  adminId: string | null;
  adminUsuario: string | null;
  adminNombres: string | null;
  adminApellidos: string | null;
  adminEmailContacto: string | null;
  adminActivo: boolean | null;
  adminDebeCambiarPassword: boolean | null;
  adminUltimoAcceso: Date | null;
  adminBloqueadoHasta: Date | null;
}

/** Tablas que se entregan en una exportación. `sesiones` queda fuera: son
 *  artefactos de autenticación, no datos del colegio. */
const TABLAS_EXPORTE = [
  'notas_periodo',
  'calificaciones',
  'evaluaciones',
  'promociones',
  'asistencias_diarias',
  'matriculas',
  'acudientes_estudiantes',
  'estudiantes',
  'horarios',
  'bloques_horarios',
  'aulas',
  'docentes_asignaturas_grupos',
  'certificados',
  'plantillas_certificados',
  'usuarios_permisos',
  'usuarios_sedes',
  'usuarios_tipos',
  'tipos_usuario',
  'roles_permisos',
  'roles',
  'periodos',
  'anios_lectivos',
  'grupos',
  'asignaturas',
  'areas',
  'grados',
  'sedes',
  'configuracion_colegio',
  'audit_log',
  'usuarios',
] as const;

export interface AdminCreado {
  id: string;
  usuario: string;
  nombres: string | null;
  apellidos: string | null;
  emailContacto: string | null;
}

@Injectable()
export class PlataformaRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  private ctx(): TenantContext {
    return platformTenantContext();
  }

  /** Limpia el bloqueo de login del admin en la misma transacción de plataforma. */
  async limpiarBloqueoAdmin(colegioId: string, usuarioId: string): Promise<boolean> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const filas = await tx
        .update(usuarios)
        .set({ intentosFallidos: 0, bloqueadoHasta: null, updatedAt: new Date() })
        .where(and(eq(usuarios.colegioId, colegioId), eq(usuarios.id, usuarioId)))
        .returning({ id: usuarios.id });
      return filas.length > 0;
    });
  }

  async listar(): Promise<FilaColegioAdmin[]> {
    return withTenant(this.db, this.ctx(), async (tx) =>
      tx
        .select({
          colegioId: colegios.id,
          codigo: colegios.codigo,
          nombre: colegios.nombre,
          estado: colegios.estado,
          eliminadoEn: colegios.deletedAt,
          adminId: usuarios.id,
          adminUsuario: usuarios.usuario,
          adminNombres: usuarios.nombres,
          adminApellidos: usuarios.apellidos,
          adminEmailContacto: usuarios.emailContacto,
          adminActivo: usuarios.activo,
          adminDebeCambiarPassword: usuarios.debeCambiarPassword,
          adminUltimoAcceso: usuarios.ultimoAcceso,
          adminBloqueadoHasta: usuarios.bloqueadoHasta,
        })
        .from(colegios)
        .leftJoin(
          usuarios,
          and(
            eq(usuarios.colegioId, colegios.id),
            eq(usuarios.esAdmin, true),
            eq(usuarios.activo, true),
          ),
        )
        .orderBy(colegios.nombre, colegios.codigo, asc(usuarios.createdAt)),
    );
  }

  async buscarPorCodigo(codigo: string): Promise<{ id: string } | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const filas = await tx
        .select({ id: colegios.id })
        .from(colegios)
        .where(sql`lower(${colegios.codigo}) = ${codigo.toLowerCase()}`)
        .limit(1);
      return filas[0] ?? null;
    });
  }

  async buscarPorId(colegioId: string): Promise<{
    id: string;
    codigo: string;
    nombre: string;
    estado: string;
    eliminadoEn: Date | null;
  } | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const filas = await tx
        .select({
          id: colegios.id,
          codigo: colegios.codigo,
          nombre: colegios.nombre,
          estado: colegios.estado,
          eliminadoEn: colegios.deletedAt,
        })
        .from(colegios)
        .where(eq(colegios.id, colegioId))
        .limit(1);
      return filas[0] ?? null;
    });
  }

  async buscarAdminPorUsuario(
    colegioId: string,
    usuario: string,
  ): Promise<{ id: string; esAdmin: boolean; activo: boolean; deletedAt: Date | null } | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const filas = await tx
        .select({
          id: usuarios.id,
          esAdmin: usuarios.esAdmin,
          activo: usuarios.activo,
          deletedAt: usuarios.deletedAt,
        })
        .from(usuarios)
        .where(
          and(
            eq(usuarios.colegioId, colegioId),
            sql`lower(${usuarios.usuario}) = ${usuario.toLowerCase()}`,
          ),
        )
        .limit(1);
      return filas[0] ?? null;
    });
  }

  async crearColegio(datos: {
    codigo: string;
    nombre: string;
    usuario: string;
    emailContacto: string;
    passwordHash: string;
    nombres?: string | undefined;
    apellidos?: string | undefined;
  }): Promise<{
    colegio: { id: string; codigo: string; nombre: string; estado: string };
    admin: AdminCreado;
  }> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const [colegio] = await tx
        .insert(colegios)
        .values({ codigo: datos.codigo, nombre: datos.nombre })
        .returning({
          id: colegios.id,
          codigo: colegios.codigo,
          nombre: colegios.nombre,
          estado: colegios.estado,
        });
      if (colegio === undefined) throw new Error('No se pudo crear el colegio');

      const [admin] = await tx
        .insert(usuarios)
        .values({
          colegioId: colegio.id,
          usuario: datos.usuario,
          emailContacto: datos.emailContacto,
          passwordHash: datos.passwordHash,
          nombres: datos.nombres ?? null,
          apellidos: datos.apellidos ?? null,
          esAdmin: true,
          debeCambiarPassword: true,
          activo: true,
        })
        .returning({
          id: usuarios.id,
          usuario: usuarios.usuario,
          nombres: usuarios.nombres,
          apellidos: usuarios.apellidos,
          emailContacto: usuarios.emailContacto,
        });
      if (admin === undefined) throw new Error('No se pudo crear el admin del colegio');

      // Los 5 roles base, en la misma transacción (función de 0015).
      await tx.execute(sql`select sembrar_roles_colegio(${colegio.id})`);
      return { colegio, admin };
    });
  }

  async cambiarEstado(
    colegioId: string,
    estado: 'ACTIVO' | 'SUSPENDIDO',
  ): Promise<{
    id: string;
    codigo: string;
    nombre: string;
    estado: string;
  } | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const ahora = new Date();
      const filas = await tx
        .update(colegios)
        .set({ estado, updatedAt: ahora })
        .where(
          and(
            eq(colegios.id, colegioId),
            isNull(colegios.deletedAt),
            ne(colegios.estado, EstadoColegio.PENDIENTE_ELIMINACION),
          ),
        )
        .returning({
          id: colegios.id,
          codigo: colegios.codigo,
          nombre: colegios.nombre,
          estado: colegios.estado,
        });
      const fila = filas[0] ?? null;
      if (fila !== null && estado === 'SUSPENDIDO') {
        // Suspender corta el acceso ya: las sesiones vivas no esperan al
        // siguiente request ni a que el cliente refresque `/auth/me`.
        await tx
          .update(sesiones)
          .set({ revocadaEn: ahora })
          .where(and(eq(sesiones.colegioId, colegioId), isNull(sesiones.revocadaEn)));
      }
      return fila;
    });
  }

  /** Admin activo con su correo de contacto, para emitir un enlace mágico. */
  async findAdminActivo(colegioId: string): Promise<AdminCreado | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const filas = await tx
        .select({
          id: usuarios.id,
          usuario: usuarios.usuario,
          nombres: usuarios.nombres,
          apellidos: usuarios.apellidos,
          emailContacto: usuarios.emailContacto,
        })
        .from(usuarios)
        .where(
          and(
            eq(usuarios.colegioId, colegioId),
            eq(usuarios.esAdmin, true),
            eq(usuarios.activo, true),
          ),
        )
        .limit(1);
      return filas[0] ?? null;
    });
  }

  /**
   * Borrado FÍSICO del colegio y todos sus datos (función SQL `eliminar_colegio`).
   * Irreversible: no hay respaldo en el servidor.
   */
  /**
   * Solicita la baja: bloquea el colegio, guarda la fecha y revoca todas sus
   * sesiones. Los datos siguen ahí durante la ventana de 30 días.
   */
  async marcarParaEliminacion(colegioId: string, fecha: Date): Promise<boolean> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const r = await tx
        .update(colegios)
        .set({
          estado: EstadoColegio.PENDIENTE_ELIMINACION,
          deletedAt: fecha,
          updatedAt: fecha,
        })
        .where(eq(colegios.id, colegioId))
        .returning({ id: colegios.id });
      if (r.length === 0) return false;
      await tx
        .update(sesiones)
        .set({ revocadaEn: fecha })
        .where(and(eq(sesiones.colegioId, colegioId), isNull(sesiones.revocadaEn)));
      return true;
    });
  }

  /** Deshace la baja dentro de la ventana: vuelve a ACTIVO y limpia la fecha. */
  async restaurarColegio(colegioId: string): Promise<boolean> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const r = await tx
        .update(colegios)
        .set({ estado: EstadoColegio.ACTIVO, deletedAt: null, updatedAt: new Date() })
        .where(eq(colegios.id, colegioId))
        .returning({ id: colegios.id });
      return r.length > 0;
    });
  }

  /** Purga física e irreversible (función SQL `eliminar_colegio`). */
  async purgarColegio(colegioId: string): Promise<Record<string, number>> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const r = await tx.execute(sql`select eliminar_colegio(${colegioId}::uuid) as conteo`);
      const fila = r[0] as { conteo: Record<string, number> } | undefined;
      return fila?.conteo ?? {};
    });
  }

  /** Colegios cuya ventana de retención ya venció. */
  async listarVencidos(dias: number): Promise<Array<{ id: string; codigo: string }>> {
    const limite = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
    return withTenant(this.db, this.ctx(), async (tx) =>
      tx
        .select({ id: colegios.id, codigo: colegios.codigo })
        .from(colegios)
        .where(
          and(
            eq(colegios.estado, EstadoColegio.PENDIENTE_ELIMINACION),
            isNotNull(colegios.deletedAt),
            lt(colegios.deletedAt, limite),
          ),
        ),
    );
  }

  /**
   * Exporta los datos del colegio para entregárselos: todas las tablas con
   * `colegio_id` menos `sesiones` (son artefactos de autenticación), y sin
   * hashes de contraseña. Pensado para escuelas de tamaño normal; un colegio
   * enorme debería exportarse por streaming/CSV más adelante.
   */
  async exportar(colegioId: string): Promise<ExportacionColegio | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const filaColegio = (
        await tx.execute(sql`select * from colegios where id = ${colegioId}::uuid limit 1`)
      )[0] as Record<string, unknown> | undefined;
      if (filaColegio === undefined) return null;

      const tablas: Record<string, unknown[]> = {};
      const totales: Record<string, number> = {};
      for (const tabla of TABLAS_EXPORTE) {
        const r = await tx.execute(
          sql`select coalesce(json_agg(x), '[]'::json) as filas
              from (select * from ${sql.identifier(tabla)} where colegio_id = ${colegioId}::uuid) x`,
        );
        const crudo = (r[0] as { filas: unknown } | undefined)?.filas ?? [];
        let filas = (typeof crudo === 'string' ? JSON.parse(crudo) : crudo) as Array<
          Record<string, unknown>
        >;
        if (tabla === 'usuarios') {
          filas = filas.map((fila) => {
            const copia = { ...fila };
            delete copia['password_hash'];
            return copia;
          });
        }
        tablas[tabla] = filas;
        totales[tabla] = filas.length;
      }
      return {
        generadoEn: new Date().toISOString(),
        colegio: filaColegio,
        tablas,
        totales,
      };
    });
  }

  /**
   * Actualiza el perfil del SUPER_ADMIN autenticado. Solo toca nombre, correo
   * y foto; nunca `usuario`, `rol`, `password_hash` ni `activo`.
   */
  async actualizarPerfilPlataforma(
    plataformaUsuarioId: string,
    datos: {
      nombreCompleto: string;
      email: string;
      fotoUrl?: string | null;
    },
  ): Promise<{ nombreCompleto: string; email: string; fotoUrl: string | null } | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const cambios: {
        nombreCompleto: string;
        email: string;
        updatedAt: Date;
        fotoUrl?: string | null;
      } = {
        nombreCompleto: datos.nombreCompleto,
        email: datos.email,
        updatedAt: new Date(),
      };
      if (datos.fotoUrl !== undefined) cambios.fotoUrl = datos.fotoUrl;

      const filas = await tx
        .update(plataformaUsuarios)
        .set(cambios)
        .where(eq(plataformaUsuarios.id, plataformaUsuarioId))
        .returning({
          nombreCompleto: plataformaUsuarios.nombreCompleto,
          email: plataformaUsuarios.email,
          fotoUrl: plataformaUsuarios.fotoUrl,
        });
      return filas[0] ?? null;
    });
  }

  async buscarPlataformaPorEmail(email: string): Promise<{ id: string } | null> {
    return withTenant(this.db, this.ctx(), async (tx) => {
      const filas = await tx
        .select({ id: plataformaUsuarios.id })
        .from(plataformaUsuarios)
        .where(sql`lower(${plataformaUsuarios.email}) = ${email.trim().toLowerCase()}`)
        .limit(1);
      return filas[0] ?? null;
    });
  }
}
