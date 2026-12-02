-- =============================================================================
-- 0022_plataforma_foto_perfil.sql
--
-- Foto del SUPER_ADMIN en su propio perfil. Se guarda como data URL ya
-- validada por el API (JPEG/PNG/WebP, máximo 2 MB). Es una solución MVP para
-- no bloquear la consola; el plan de perfil prevé mover el binario a
-- almacenamiento de objetos cuando se elija proveedor.
--
-- Idempotente: se puede re-ejecutar.
-- =============================================================================

ALTER TABLE plataforma_usuarios
  ADD COLUMN IF NOT EXISTS foto_url text;
