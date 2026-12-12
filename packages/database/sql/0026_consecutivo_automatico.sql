-- 0026 — folio automático de certificados.
--
-- `certificados.consecutivo` deja de ser texto libre opcional y pasa a ser un
-- folio `AAAA-000001` (año de emisión + secuencia de 6 dígitos), único por
-- colegio. Lo asigna el API en la emisión; el colegio ya no lo teclea.
--
-- No hay retrocompatibilidad acordada: si la columna todavía es nullable, se
-- normalizan TODOS los valores existentes (se descartan los folios libres) y se
-- numeran por colegio y año de emisión en `America/Bogota`, ordenados por fecha.
-- El bloque se salta si la columna ya es NOT NULL, así que `db:rls` puede
-- reaplicarse sin renumerar.
--
-- Un colegio puede tener su propio `2026-000001`; el UNIQUE es por colegio.

DO $$
DECLARE
  es_nullable text;
BEGIN
  SELECT is_nullable INTO es_nullable
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'certificados'
    AND column_name = 'consecutivo';

  IF es_nullable = 'YES' THEN
    -- Se reemplazan los folios libres: el formato nuevo es del sistema.
    UPDATE certificados SET consecutivo = NULL;

    WITH numerados AS (
      SELECT
        id,
        to_char(fecha_generacion AT TIME ZONE 'America/Bogota', 'YYYY') AS anio,
        row_number() OVER (
          PARTITION BY
            colegio_id,
            to_char(fecha_generacion AT TIME ZONE 'America/Bogota', 'YYYY')
          ORDER BY fecha_generacion, id
        ) AS numero
      FROM certificados
    )
    UPDATE certificados c
    SET consecutivo = n.anio || '-' || lpad(n.numero::text, 6, '0')
    FROM numerados n
    WHERE c.id = n.id;

    ALTER TABLE certificados ALTER COLUMN consecutivo SET NOT NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS certificados_colegio_consecutivo_unique
  ON certificados (colegio_id, consecutivo);
