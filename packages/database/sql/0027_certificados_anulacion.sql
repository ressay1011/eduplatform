-- 0027 — anulación de certificados.
--
-- Un certificado emitido puede anularse (por ejemplo, si se emitió con el
-- estudiante o la plantilla equivocados). La anulación es irreversible: no se
-- reactiva; si hace falta otro, se emite de nuevo. El estado es explícito para
-- que la verificación pública pueda responder `valido: false` sin confundirlo
-- con un código inexistente.
--
-- Idempotente: `db:push` crea las columnas desde el esquema Drizzle; este script
-- las asegura y agrega las restricciones.

ALTER TABLE certificados
  ADD COLUMN IF NOT EXISTS estado text NOT NULL DEFAULT 'VIGENTE';
ALTER TABLE certificados
  ADD COLUMN IF NOT EXISTS anulado_en timestamptz;
ALTER TABLE certificados
  ADD COLUMN IF NOT EXISTS anulado_por_id uuid REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE certificados
  ADD COLUMN IF NOT EXISTS motivo_anulacion text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'certificados_estado_check'
  ) THEN
    ALTER TABLE certificados
      ADD CONSTRAINT certificados_estado_check
      CHECK (estado IN ('VIGENTE', 'ANULADO'));
  END IF;
END $$;

-- Un anulado siempre tiene fecha; un vigente nunca. El motivo y el actor son
-- opcionales en la BD (el actor puede quedar en null si se borra el usuario),
-- pero el API los exige al anular.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'certificados_anulacion_coherente_check'
  ) THEN
    ALTER TABLE certificados
      ADD CONSTRAINT certificados_anulacion_coherente_check
      CHECK (
        (estado = 'VIGENTE' AND anulado_en IS NULL)
        OR (estado = 'ANULADO' AND anulado_en IS NOT NULL)
      );
  END IF;
END $$;
