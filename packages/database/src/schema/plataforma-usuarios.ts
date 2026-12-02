/**
 * plataforma_usuarios — usuarios del nivel PLATAFORMA (equipo SaaS:
 * super-admins y soporte). NO pertenecen a ningún colegio.
 *
 * ADR-002: esta tabla NO es tenant-scoped; su acceso queda restringido
 * por política RLS propia (solo con app.is_platform_admin = true).
 */

import { sql } from 'drizzle-orm';
import { boolean, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { RolPlataforma } from '@eduplatform/types';
import { timestamps } from './_tenant';

export const plataformaUsuarios = pgTable(
  'plataforma_usuarios',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    email: text('email').notNull().unique(),
    /** Identificador de login: `usuario@eduplatform` (único sin caja). */
    usuario: text('usuario').notNull(),
    passwordHash: text('password_hash').notNull(),
    nombreCompleto: text('nombre_completo').notNull(),
    /** Foto de perfil como data URL ya validada por el API (MVP). */
    fotoUrl: text('foto_url'),
    rol: text('rol', { enum: [RolPlataforma.SUPER_ADMIN] }).notNull(),
    activo: boolean('activo').notNull().default(true),
    /** Primer login: la temporal debe cambiarse antes de usar la consola. */
    debeCambiarPassword: boolean('debe_cambiar_password').notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex('plataforma_usuarios_usuario_unique').on(sql`lower(${t.usuario})`)],
);

export type PlataformaUsuario = typeof plataformaUsuarios.$inferSelect;
export type NewPlataformaUsuario = typeof plataformaUsuarios.$inferInsert;
