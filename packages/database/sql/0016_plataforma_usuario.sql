-- =============================================================================
-- 0016_plataforma_usuario.sql
--
-- El SUPER_ADMIN entra por el MISMO login que todos, con el código reservado
-- `eduplatform`: `usuario@eduplatform`. Para eso necesita un `usuario` propio
-- (el email sigue siendo dato de contacto). Se rellena desde la parte local del
-- email para no romper filas existentes.
--
-- Idempotente.
-- =============================================================================

ALTER TABLE plataforma_usuarios ADD COLUMN IF NOT EXISTS usuario text;

UPDATE plataforma_usuarios
SET usuario = lower(split_part(email, '@', 1))
WHERE usuario IS NULL OR usuario = '';

ALTER TABLE plataforma_usuarios ALTER COLUMN usuario SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS plataforma_usuarios_usuario_unique
  ON plataforma_usuarios (lower(usuario));
