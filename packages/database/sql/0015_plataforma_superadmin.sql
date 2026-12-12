-- =============================================================================
-- 0015_plataforma_superadmin.sql
--
-- 1) Deja un solo rol de plataforma: SUPER_ADMIN. SOPORTE desaparece del
--    producto (decisión 2026-11-22): la plataforma solo crea colegio + admin,
--    lista admins y resetea la contraseña del admin.
-- 2) Crea `sembrar_roles_colegio(uuid)` para que el alta de un colegio por la
--    API deje sus 5 roles base en la misma transacción (mismo contenido que
--    0003_roles_seed.sql, acotado a un colegio).
--
-- Idempotente: se puede re-ejecutar.
-- =============================================================================

-- Cualquier fila vieja con SOPORTE pasa a SUPER_ADMIN antes de cerrar el check.
UPDATE plataforma_usuarios SET rol = 'SUPER_ADMIN' WHERE rol <> 'SUPER_ADMIN';

ALTER TABLE plataforma_usuarios DROP CONSTRAINT IF EXISTS plataforma_usuarios_rol_check;
ALTER TABLE plataforma_usuarios
  ADD CONSTRAINT plataforma_usuarios_rol_check CHECK (rol = 'SUPER_ADMIN');

-- Roles base de UN colegio (los 5 predeterminados y sus permisos).
CREATE OR REPLACE FUNCTION sembrar_roles_colegio(p_colegio uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO roles (colegio_id, nombre, descripcion, tipo_persona, es_predeterminado)
  SELECT p_colegio, d.nombre, d.descripcion, d.tipo_persona, true
  FROM (VALUES
    ('Docente',     'Registra notas y asistencia de sus cursos',            'EMPLEADO'),
    ('Estudiante',  'Consulta sus notas, horario y documentos',             'ESTUDIANTE'),
    ('Acudiente',   'Consulta la información de sus hijos',                 'ACUDIENTE'),
    ('Coordinador', 'Supervisa notas, asistencia y horarios del colegio',   'EMPLEADO'),
    ('Secretaría',  'Gestiona estudiantes, matrículas y certificados',      'EMPLEADO')
  ) AS d(nombre, descripcion, tipo_persona)
  ON CONFLICT (colegio_id, nombre) DO NOTHING;

  WITH mapa(rol, codigo) AS (VALUES
    ('Docente',    'calificaciones.ver_propias'),
    ('Docente',    'calificaciones.editar'),
    ('Docente',    'asistencia.registrar'),
    ('Docente',    'asistencia.ver'),
    ('Docente',    'horarios.ver'),
    ('Docente',    'estudiantes.ver'),
    ('Docente',    'portal.consultar'),

    ('Estudiante', 'portal.consultar'),
    ('Estudiante', 'horarios.ver'),

    ('Acudiente',  'portal.consultar'),

    ('Coordinador','calificaciones.ver_todas'),
    ('Coordinador','asistencia.ver'),
    ('Coordinador','horarios.ver'),
    ('Coordinador','horarios.editar'),
    ('Coordinador','grupos.administrar'),
    ('Coordinador','estudiantes.ver'),
    ('Coordinador','documentos.generar'),
    ('Coordinador','documentos.generar_masivo'),
    ('Coordinador','documentos.ver_historial'),

    ('Secretaría', 'estudiantes.ver'),
    ('Secretaría', 'estudiantes.crear'),
    ('Secretaría', 'estudiantes.editar'),
    ('Secretaría', 'estudiantes.importar'),
    ('Secretaría', 'acudientes.administrar'),
    ('Secretaría', 'usuarios.ver'),
    ('Secretaría', 'matriculas.administrar'),
    ('Secretaría', 'documentos.generar'),
    ('Secretaría', 'documentos.ver_historial'),
    ('Secretaría', 'documentos.anular'),
    ('Secretaría', 'horarios.ver')
  )
  INSERT INTO roles_permisos (colegio_id, rol_id, permiso_id)
  SELECT ro.colegio_id, ro.id, p.id
  FROM roles ro
  JOIN mapa m ON m.rol = ro.nombre
  JOIN permisos p ON p.codigo = m.codigo
  WHERE ro.colegio_id = p_colegio
  ON CONFLICT (rol_id, permiso_id) DO NOTHING;
END $$;
