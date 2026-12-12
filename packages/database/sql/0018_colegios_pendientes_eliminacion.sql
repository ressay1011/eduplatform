-- =============================================================================
-- 0018_colegios_pendientes_eliminacion.sql
--
-- La baja de un colegio ya no es inmediata: `estado = 'PENDIENTE_ELIMINACION'`
-- y `deleted_at` guarda la fecha de la solicitud. Los datos se conservan 30
-- días (ventana de arrepentimiento) y luego se purgan con `eliminar_colegio`.
--
-- `estado` es texto + enum de TypeScript (no un tipo de PostgreSQL), así que
-- el valor nuevo no requiere ALTER TYPE. Solo se indexa la cola de purga.
--
-- Idempotente.
-- =============================================================================

CREATE INDEX IF NOT EXISTS colegios_pendientes_eliminacion_idx
  ON colegios (deleted_at)
  WHERE estado = 'PENDIENTE_ELIMINACION';

COMMENT ON COLUMN colegios.deleted_at IS
  'Baja lógica: fecha de solicitud de eliminación. La purga física ocurre 30 días después.';
