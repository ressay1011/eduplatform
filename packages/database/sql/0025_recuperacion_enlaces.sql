-- 0025 — correo de contacto y enlaces mágicos de recuperación.
--
-- El usuario@codigo es el login, no una dirección real. `email_contacto` guarda
-- el correo al que se envía el enlace; es opcional para usuarios normales y
-- obligatorio para el admin (se exige en el alta y en su perfil).
--
-- `enlaces_recuperacion` guarda solo el SHA-256 del token. El token en claro
-- únicamente viaja en el correo; un enlace es de un solo uso y expira.

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS email_contacto text;

-- El enlace enviado deja la solicitud en ENVIADA (ya no requiere atención
-- manual); se conserva el histórico y la cola solo mira PENDIENTE.
ALTER TABLE solicitudes_recuperacion
  DROP CONSTRAINT IF EXISTS solicitudes_recuperacion_estado_check;
ALTER TABLE solicitudes_recuperacion
  ADD CONSTRAINT solicitudes_recuperacion_estado_check
  CHECK (estado IN ('RECIBIDA', 'PENDIENTE', 'ENVIADA', 'ATENDIDA', 'CANCELADA', 'DESCARTADA'));

CREATE TABLE IF NOT EXISTS enlaces_recuperacion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  colegio_id uuid NOT NULL REFERENCES colegios(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  solicitud_id uuid REFERENCES solicitudes_recuperacion(id) ON DELETE SET NULL,
  token_hash text NOT NULL,
  expira_en timestamptz NOT NULL,
  usado_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS enlaces_recuperacion_token_unique
  ON enlaces_recuperacion (token_hash);

CREATE INDEX IF NOT EXISTS enlaces_recuperacion_usuario_idx
  ON enlaces_recuperacion (colegio_id, usuario_id, creado_en);

ALTER TABLE enlaces_recuperacion ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS enlaces_recuperacion_tenant_policy ON enlaces_recuperacion;
CREATE POLICY enlaces_recuperacion_tenant_policy ON enlaces_recuperacion FOR ALL
  USING (colegio_id = current_setting('app.current_tenant', true)::uuid)
  WITH CHECK (colegio_id = current_setting('app.current_tenant', true)::uuid);

DROP POLICY IF EXISTS enlaces_recuperacion_platform_policy ON enlaces_recuperacion;
CREATE POLICY enlaces_recuperacion_platform_policy ON enlaces_recuperacion FOR ALL
  USING (current_setting('app.is_platform_admin', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE, DELETE ON enlaces_recuperacion TO app_user;
