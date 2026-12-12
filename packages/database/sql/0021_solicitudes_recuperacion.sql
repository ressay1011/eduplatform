-- =============================================================================
-- 0021_solicitudes_recuperacion.sql
--
-- Cola de solicitudes hechas desde el login público. La fila nace RECIBIDA sin
-- consultar `usuarios` (la respuesta HTTP no depende de que la cuenta exista);
-- un worker interno la pasa a PENDIENTE o DESCARTADA.
--
-- Idempotente: se puede re-ejecutar. Se aplica con `pnpm db:rls` después del
-- `db:push` que crea la tabla desde el esquema Drizzle.
-- =============================================================================

CREATE TABLE IF NOT EXISTS solicitudes_recuperacion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  colegio_id uuid NOT NULL REFERENCES colegios(id) ON DELETE CASCADE,
  usuario_id uuid REFERENCES usuarios(id) ON DELETE CASCADE,
  identificador text NOT NULL,
  estado text NOT NULL DEFAULT 'RECIBIDA'
    CHECK (estado IN ('RECIBIDA', 'PENDIENTE', 'ATENDIDA', 'CANCELADA', 'DESCARTADA')),
  creada_en timestamptz NOT NULL DEFAULT now(),
  resuelta_en timestamptz,
  atendida_en timestamptz,
  atendida_por_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  CONSTRAINT solicitudes_recuperacion_identificador_no_vacio CHECK (identificador <> '')
);

CREATE INDEX IF NOT EXISTS solicitudes_recuperacion_colegio_estado_idx
  ON solicitudes_recuperacion (colegio_id, estado, creada_en);

-- Una sola solicitud abierta por usuario/colegio. Incluye RECIBIDA: evita que
-- dos peticiones simultáneas creen dos tareas antes de que el worker resuelva.
CREATE UNIQUE INDEX IF NOT EXISTS solicitudes_recuperacion_abierta_unique
  ON solicitudes_recuperacion (colegio_id, lower(identificador))
  WHERE estado IN ('RECIBIDA', 'PENDIENTE');

ALTER TABLE solicitudes_recuperacion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS solicitudes_recuperacion_tenant_policy ON solicitudes_recuperacion;
CREATE POLICY solicitudes_recuperacion_tenant_policy ON solicitudes_recuperacion FOR ALL
  USING (colegio_id = current_setting('app.current_tenant', true)::uuid)
  WITH CHECK (colegio_id = current_setting('app.current_tenant', true)::uuid);

DROP POLICY IF EXISTS solicitudes_recuperacion_platform_policy ON solicitudes_recuperacion;
CREATE POLICY solicitudes_recuperacion_platform_policy ON solicitudes_recuperacion FOR ALL
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE, DELETE ON solicitudes_recuperacion TO app_user;
