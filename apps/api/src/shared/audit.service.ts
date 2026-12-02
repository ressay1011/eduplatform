/**
 * AuditService — escritura de `audit_log` (obligatoria: Ley 1581, AGENTS.md §1.2).
 * Una fila por acción sensible (login, cambios, accesos denegados...).
 *
 * La auditoría NUNCA debe tumbar la operación principal: si falla la escritura
 * del log, se registra el error y se continúa (try/catch deliberado).
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  auditLog,
  usuarios,
  withTenant,
  type Database,
  type TenantContext,
} from '@eduplatform/database';
import { DATABASE } from './database.module';

export type AuditAction =
  | 'READ'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'EXPORT'
  | 'LOGIN'
  | 'LOGOUT'
  | 'LOGIN_FAILED'
  | 'PERMISSION_DENIED';

export interface AuditEntry {
  accion: AuditAction;
  /** Entidad afectada ('auth', 'usuarios', 'calificaciones'...). */
  entidad: string;
  entidadId?: string;
  /** Colegio del evento. Sin colegio = acción de plataforma (cross-tenant). */
  colegioId?: string;
  usuarioId?: string;
  metadata?: {
    motivo?: string;
    cambios?: Record<string, { antes: unknown; despues: unknown }>;
  };
}

/** UUID dummy para operaciones de plataforma (el valor no filtra nada: la
 *  política RLS que aplica es la de platform_admin cuando no hay colegio). */
const SIN_COLEGIO = '00000000-0000-0000-0000-000000000000';

/** Tope de tamaño de la metadata (un diff gigante infla el WAL). */
const MAX_METADATA_JSON = 2048;

/**
 * Recorta la metadata antes de escribirla (S11 del informe): los diffs de
 * permisos pueden ser enormes. R6: ya no se recogen IP ni user-agent.
 */
function metadataAcotada(
  metadata: NonNullable<AuditEntry['metadata']> | undefined,
): NonNullable<AuditEntry['metadata']> | null {
  if (metadata === undefined) return null;
  const acotada: NonNullable<AuditEntry['metadata']> = { ...metadata };
  if (JSON.stringify(acotada).length > MAX_METADATA_JSON) {
    // El diff no cabe: se conserva el motivo y se marca el recorte.
    return { ...acotada, cambios: { truncado: { antes: null, despues: true } } };
  }
  return acotada;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async registrar(entry: AuditEntry): Promise<void> {
    try {
      const ctx: TenantContext = {
        colegioId: entry.colegioId ?? SIN_COLEGIO,
        isPlatformAdmin: entry.colegioId === undefined,
        ...(entry.usuarioId !== undefined ? { userId: entry.usuarioId } : {}),
      };
      await withTenant(this.db, ctx, async (tx) => {
        // Snapshot del actor: si mañana cambia el nombre de usuario, las
        // entradas anteriores conservan quién hizo el cambio en ese momento.
        let actorUsuario: string | null = null;
        let actorNombre: string | null = null;
        if (entry.usuarioId !== undefined && entry.colegioId !== undefined) {
          const [actor] = await tx
            .select({
              usuario: usuarios.usuario,
              nombres: usuarios.nombres,
              apellidos: usuarios.apellidos,
            })
            .from(usuarios)
            .where(and(eq(usuarios.id, entry.usuarioId), eq(usuarios.colegioId, entry.colegioId)))
            .limit(1);
          if (actor !== undefined) {
            actorUsuario = actor.usuario;
            actorNombre = [actor.nombres, actor.apellidos].filter(Boolean).join(' ').trim() || null;
          }
        }
        await tx.insert(auditLog).values({
          colegioId: entry.colegioId ?? null,
          usuarioId: entry.usuarioId ?? null,
          actorUsuario,
          actorNombre,
          accion: entry.accion,
          entidad: entry.entidad,
          entidadId: entry.entidadId ?? null,
          metadata: metadataAcotada(entry.metadata),
        });
      });
    } catch (err) {
      this.logger.error(
        `No se pudo escribir audit_log (${entry.accion} ${entry.entidad}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
