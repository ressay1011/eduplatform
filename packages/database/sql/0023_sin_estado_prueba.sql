-- =============================================================================
-- 0023_sin_estado_prueba.sql
--
-- Se retira el estado `PRUEBA` del producto: un colegio nace `ACTIVO` y solo
-- puede quedar `SUSPENDIDO` o `PENDIENTE_ELIMINACION`. La migración convierte
-- las filas existentes y deja una restricción para que no vuelva a entrar.
--
-- Idempotente. Se aplica con `db:rls`.
-- =============================================================================

ALTER TABLE colegios
  ALTER COLUMN estado SET DEFAULT 'ACTIVO';

-- Coherencia con 0020: un estado distinto de PENDIENTE_ELIMINACION exige
-- `deleted_at` nulo. Se limpia la fecha por si alguna fila antigua quedó
-- inconsistente antes del cambio.
UPDATE colegios
SET estado = 'ACTIVO', deleted_at = NULL, updated_at = now()
WHERE estado = 'PRUEBA';

ALTER TABLE colegios
  DROP CONSTRAINT IF EXISTS colegios_estado_valido;

ALTER TABLE colegios
  ADD CONSTRAINT colegios_estado_valido
  CHECK (estado IN ('ACTIVO', 'SUSPENDIDO', 'PENDIENTE_ELIMINACION'));

COMMENT ON CONSTRAINT colegios_estado_valido ON colegios IS
  'Estados válidos: ACTIVO, SUSPENDIDO y PENDIENTE_ELIMINACION. PRUEBA se retiró.';
