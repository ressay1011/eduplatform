-- =============================================================================
-- 0024_reglas_admin.sql
--
-- Regla: un colegio tiene un único ADMIN activo y su cuenta es estable. La
-- cuenta no se reemplaza ni se elimina; el cambio de persona se hace cambiando
-- la parte local del usuario y la contraseña.
--
-- También separa las solicitudes de recuperación del admin (las atiende
-- plataforma) y conserva en audit_log una copia histórica del actor.
--
-- Idempotente: se puede re-ejecutar. `db:push` crea las columnas desde el
-- esquema Drizzle; este script las asegura y agrega las restricciones.
-- =============================================================================

-- Un solo admin activo por colegio. Si una base antigua tuviera duplicados,
-- este índice falla de forma explícita en vez de dejar el invariante a medias.
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_un_admin_activo
  ON usuarios (colegio_id)
  WHERE es_admin = true AND activo = true AND deleted_at IS NULL;

-- Copia del actor para que el log no cambie cuando se renombra la cuenta.
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_usuario text;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_nombre text;

UPDATE audit_log AS a
SET actor_usuario = u.usuario,
    actor_nombre = nullif(trim(concat(u.nombres, ' ', u.apellidos)), '')
FROM usuarios AS u
WHERE a.usuario_id = u.id
  AND (a.actor_usuario IS NULL OR a.actor_nombre IS NULL);

-- Ámbito de la solicitud: el colegio solo ve las de usuarios normales; el
-- admin que perdió la clave cae en la cola de plataforma.
ALTER TABLE solicitudes_recuperacion
  ADD COLUMN IF NOT EXISTS ambito text NOT NULL DEFAULT 'COLEGIO';

-- Una solicitud de un admin ya resuelta no puede quedarse en la cola del
-- colegio: se reclasifica para que la atienda plataforma (idempotente).
UPDATE solicitudes_recuperacion AS s
SET ambito = 'PLATAFORMA'
FROM usuarios AS u
WHERE s.usuario_id = u.id
  AND u.es_admin = true
  AND s.estado = 'PENDIENTE'
  AND s.ambito <> 'PLATAFORMA';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'solicitudes_recuperacion_ambito_check'
  ) THEN
    ALTER TABLE solicitudes_recuperacion
      ADD CONSTRAINT solicitudes_recuperacion_ambito_check
      CHECK (ambito IN ('COLEGIO', 'PLATAFORMA'));
  END IF;
END $$;

ALTER TABLE solicitudes_recuperacion
  ADD COLUMN IF NOT EXISTS atendida_por_plataforma_id uuid
  REFERENCES plataforma_usuarios(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS solicitudes_recuperacion_ambito_estado_idx
  ON solicitudes_recuperacion (ambito, estado, creada_en);
