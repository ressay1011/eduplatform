-- =============================================================================
-- 0017_eliminar_colegio.sql
--
-- Borrado FÍSICO y total de un colegio: cuando una institución se va de la
-- plataforma y no quiere que sus datos se conserven. No es una suspensión.
--
-- El orden es de hijos a padres (cada tabla antes que las que la referencian),
-- el mismo que ya usa docs/herramientas/vaciar-colegios.mjs. Los conteos se
-- devuelven para la auditoría de la baja; la auditoría del propio colegio se
-- borra también (es dato suyo), y el registro de la operación queda en
-- audit_log SIN colegio_id, en el nivel plataforma.
--
-- No hay respaldo en el servidor: la operación es irreversible.
-- Idempotente: CREATE OR REPLACE.
-- =============================================================================

CREATE OR REPLACE FUNCTION eliminar_colegio(p_colegio uuid)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  -- De hijos a padres. `colegios` se borra al final, fuera del arreglo.
  tablas text[] := ARRAY[
    'notas_periodo',
    'calificaciones',
    'evaluaciones',
    'promociones',
    'asistencias_diarias',
    'matriculas',
    'acudientes_estudiantes',
    'estudiantes',
    'horarios',
    'bloques_horarios',
    'aulas',
    'docentes_asignaturas_grupos',
    'certificados',
    'plantillas_certificados',
    'usuarios_permisos',
    'usuarios_sedes',
    'usuarios_tipos',
    'tipos_usuario',
    'roles_permisos',
    'roles',
    'periodos',
    'anios_lectivos',
    'grupos',
    'asignaturas',
    'areas',
    'grados',
    'sedes',
    'configuracion_colegio',
    'sesiones',
    'audit_log',
    'usuarios'
  ];
  t text;
  n bigint;
  conteo jsonb := '{}'::jsonb;
BEGIN
  FOREACH t IN ARRAY tablas LOOP
    EXECUTE format('DELETE FROM %I WHERE colegio_id = $1', t) USING p_colegio;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN
      conteo := conteo || jsonb_build_object(t, n);
    END IF;
  END LOOP;

  DELETE FROM colegios WHERE id = p_colegio;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    RAISE EXCEPTION 'El colegio % no existe', p_colegio;
  END IF;
  conteo := conteo || jsonb_build_object('colegios', n);

  RETURN conteo;
END;
$$;

COMMENT ON FUNCTION eliminar_colegio(uuid) IS
  'Borra físicamente un colegio y todos sus datos (irreversible). Devuelve el conteo por tabla.';
