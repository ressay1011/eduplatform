-- =============================================================================
-- 0019_plataforma_debe_cambiar_password.sql
--
-- El SUPER_ADMIN recibe una contraseña temporal al sembrarse. Hasta ahora no
-- había flag para obligarlo a cambiarla (la tabla no lo tenía) y la pantalla de
-- /cambiar-password redirigía las sesiones de plataforma.
--
-- Se añade con DEFAULT true: cualquier fila existente (la del primer
-- SUPER_ADMIN ya sembrado) queda obligada a cambiarla en el siguiente login.
-- Idempotente: si la columna ya existe, no se toca (no resetearía flags ya
-- limpiados).
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'plataforma_usuarios'
      AND column_name = 'debe_cambiar_password'
  ) THEN
    ALTER TABLE plataforma_usuarios
      ADD COLUMN debe_cambiar_password boolean NOT NULL DEFAULT true;
  END IF;
END $$;
