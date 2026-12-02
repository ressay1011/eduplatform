-- =============================================================================
-- 0028_sesiones_recordar.sql
--
-- «Mantener sesión» debe ser una decisión real: la cookie persistente no puede
-- quedar inutilizada por el corte de inactividad de 60 minutos. `recordar`
-- solo lo activa el login de colegio con rememberMe; plataforma siempre false.
--
-- Idempotente: se puede re-ejecutar. La vista se recrea porque el orden de sus
-- columnas es parte del contrato de las consultas pre-tenant.
-- =============================================================================

ALTER TABLE sesiones
  ADD COLUMN IF NOT EXISTS recordar boolean NOT NULL DEFAULT false;

DROP VIEW IF EXISTS sesiones_auth;
CREATE VIEW sesiones_auth AS
  SELECT id,
         colegio_id,
         usuario_id,
         plataforma_usuario_id,
         token_hash,
         expira_en,
         revocada_en,
         ultima_actividad_en,
         recordar
  FROM sesiones;

GRANT SELECT ON sesiones_auth TO app_user;
