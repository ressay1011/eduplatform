-- =============================================================================
-- 0020_colegios_eliminacion_coherente.sql
--
-- M-03: un colegio no puede quedar ACTIVO (o SUSPENDIDO) conservando
-- `deleted_at`. La baja de 30 días usa el estado `PENDIENTE_ELIMINACION` y la
-- purga busca esa combinación; si un PATCH dejaba ACTIVO + deleted_at, el
-- colegio quedaba fuera de la purga y además podía volver a entrar.
--
-- Regla: `PENDIENTE_ELIMINACION` ⇔ `deleted_at IS NOT NULL`.
-- La restauración (`/restaurar`) es la única transición que limpia la fecha.
--
-- Idempotente. Se aplica con `db:rls` (después de `db:push`).
-- =============================================================================

-- 1) Filas pendientes sin fecha: no hay ventana que calcular; se fija ahora.
UPDATE colegios
SET deleted_at = now()
WHERE estado = 'PENDIENTE_ELIMINACION'
  AND deleted_at IS NULL;

-- 2) Filas con fecha pero en otro estado (el bug de M-03): la fecha manda.
UPDATE colegios
SET estado = 'PENDIENTE_ELIMINACION'
WHERE deleted_at IS NOT NULL
  AND estado <> 'PENDIENTE_ELIMINACION';

-- 3) La base impide repetir la combinación incoherente.
ALTER TABLE colegios
  DROP CONSTRAINT IF EXISTS colegios_eliminacion_coherente;

ALTER TABLE colegios
  ADD CONSTRAINT colegios_eliminacion_coherente
  CHECK (
    (estado = 'PENDIENTE_ELIMINACION' AND deleted_at IS NOT NULL)
    OR (estado <> 'PENDIENTE_ELIMINACION' AND deleted_at IS NULL)
  );

COMMENT ON CONSTRAINT colegios_eliminacion_coherente ON colegios IS
  'M-03: PENDIENTE_ELIMINACION exige deleted_at; cualquier otro estado lo prohíbe.';
