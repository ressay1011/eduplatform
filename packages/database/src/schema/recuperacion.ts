/**
 * Solicitudes de recuperación de contraseña.
 *
 * El login público inserta una fila `RECIBIDA` sin consultar `usuarios`; así la
 * respuesta HTTP no depende de que la cuenta exista. Un worker interno la
 * resuelve después a `PENDIENTE` (cuenta activa) o `DESCARTADA`. Solo las
 * `PENDIENTE` se muestran en el panel del admin.
 */
import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { ESTADOS_SOLICITUD_RECUPERACION, AMBITOS_SOLICITUD_RECUPERACION } from '@eduplatform/types';
import { colegios } from './colegios';
import { plataformaUsuarios } from './plataforma-usuarios';
import { usuarios } from './usuarios';

export const solicitudesRecuperacion = pgTable(
  'solicitudes_recuperacion',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    colegioId: uuid('colegio_id')
      .notNull()
      .references(() => colegios.id, { onDelete: 'cascade' }),
    /** Se completa cuando el worker confirma que el identificador existe. */
    usuarioId: uuid('usuario_id').references(() => usuarios.id, { onDelete: 'cascade' }),
    /** Identificador tal como lo escribió el usuario, normalizado a minúsculas. */
    identificador: text('identificador').notNull(),
    /** `PLATAFORMA` cuando el afectado es el admin y no puede atender su propia solicitud. */
    ambito: text('ambito', { enum: AMBITOS_SOLICITUD_RECUPERACION }).notNull().default('COLEGIO'),
    estado: text('estado', { enum: ESTADOS_SOLICITUD_RECUPERACION }).notNull().default('RECIBIDA'),
    creadaEn: timestamp('creada_en', { withTimezone: true, mode: 'date' })
      .notNull()
      .default(sql`now()`),
    /** `RECIBIDA` con valor no nulo = reclamada por un worker y en proceso. */
    resueltaEn: timestamp('resuelta_en', { withTimezone: true, mode: 'date' }),
    atendidaEn: timestamp('atendida_en', { withTimezone: true, mode: 'date' }),
    atendidaPorId: uuid('atendida_por_id').references(() => usuarios.id, {
      onDelete: 'set null',
    }),
    /** Actor de plataforma que atendió una solicitud de admin. */
    atendidaPorPlataformaId: uuid('atendida_por_plataforma_id').references(
      () => plataformaUsuarios.id,
      { onDelete: 'set null' },
    ),
  },
  (t) => [
    index('solicitudes_recuperacion_colegio_estado_idx').on(t.colegioId, t.estado, t.creadaEn),
    // Una sola solicitud abierta por identificador y colegio. `RECIBIDA` también
    // cuenta: si el worker aún no la resolvió, no se crea otra.
    uniqueIndex('solicitudes_recuperacion_abierta_unique')
      .on(t.colegioId, sql`lower(${t.identificador})`)
      .where(sql`${t.estado} in ('RECIBIDA', 'PENDIENTE')`),
  ],
);

export type SolicitudRecuperacion = typeof solicitudesRecuperacion.$inferSelect;
export type NuevaSolicitudRecuperacion = typeof solicitudesRecuperacion.$inferInsert;

/**
 * Enlaces mágicos de recuperación: el token en claro solo viaja en el correo.
 * En la BD queda su SHA-256, la expiración y el uso; un enlace es de un solo uso.
 */
export const enlacesRecuperacion = pgTable(
  'enlaces_recuperacion',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    colegioId: uuid('colegio_id')
      .notNull()
      .references(() => colegios.id, { onDelete: 'cascade' }),
    usuarioId: uuid('usuario_id')
      .notNull()
      .references(() => usuarios.id, { onDelete: 'cascade' }),
    /** Solicitud que originó el enlace, si existe (la cola de emergencia no siempre). */
    solicitudId: uuid('solicitud_id').references(() => solicitudesRecuperacion.id, {
      onDelete: 'set null',
    }),
    tokenHash: text('token_hash').notNull(),
    expiraEn: timestamp('expira_en', { withTimezone: true, mode: 'date' }).notNull(),
    usadoEn: timestamp('usado_en', { withTimezone: true, mode: 'date' }),
    creadoEn: timestamp('creado_en', { withTimezone: true, mode: 'date' })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    uniqueIndex('enlaces_recuperacion_token_unique').on(t.tokenHash),
    index('enlaces_recuperacion_usuario_idx').on(t.colegioId, t.usuarioId, t.creadoEn),
  ],
);

export type EnlaceRecuperacion = typeof enlacesRecuperacion.$inferSelect;
