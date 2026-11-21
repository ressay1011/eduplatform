-- =============================================================================
-- 0014 · Nombre del rector en el colegio
--
-- El MEN publica el rector de cada establecimiento en `cfw5-qzt5`. Se guarda al
-- buscar el código DANE (no se pide en el formulario) porque va en actas y
-- certificados. Nullable: los colegios que entraron a mano no lo tienen.
-- =============================================================================

ALTER TABLE colegios ADD COLUMN IF NOT EXISTS rector text;

COMMENT ON COLUMN colegios.rector IS
  'Rector o rectora que reporta el MEN (cfw5-qzt5); se carga al buscar el DANE.';
