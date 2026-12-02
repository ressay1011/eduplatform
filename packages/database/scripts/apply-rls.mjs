/**
 * apply-rls.mjs — aplica RLS, el seed de permisos y las migraciones SQL.
 *
 * Uso: `pnpm db:rls` (desde packages/database) después de `pnpm db:push`.
 * Se conecta como app_migrator (dueño del esquema) leyendo DATABASE_URL
 * del entorno. Todos los SQL son idempotentes.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const here = dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL;
if (url === undefined || url === '') {
  // Sin credenciales en el código: la cadena llega por entorno (.env o CI).
  console.error('Falta DATABASE_URL (rol app_migrator) para aplicar RLS.');
  process.exit(1);
}

const sql = postgres(url, { max: 1 });

const ARCHIVOS = [
  '0001_rls_policies.sql',
  '0002_seed_permisos.sql',
  '0003_roles_seed.sql',
  // 0008 es aditiva: rellena `colegios.codigo` desde el subdominio y crea los
  // índices sin caja. Se reaplica en cada `db:rls` sin efecto si ya está.
  '0008_codigo_colegio.sql',
  // 0009 recrea la vista pública con el código; 0010 completa el sufijo en los
  // usuarios que quedaron sin él. Las dos son idempotentes.
  '0009_colegio_publico_codigo.sql',
  '0010_usuarios_con_codigo.sql',
  // 0011 es DESTRUCTIVA: borra `colegios.subdominio`. Va la última y solo con el
  // código ya desplegado (etapas A–C); normaliza antes los identificadores.
  '0011_sin_subdominio.sql',
  // 0015: un solo rol de plataforma + función de roles base para el alta por API.
  '0015_plataforma_superadmin.sql',
  // 0016: usuario de login del nivel plataforma (`usuario@eduplatform`).
  '0016_plataforma_usuario.sql',
  // 0017: baja física de un colegio y todos sus datos.
  '0017_eliminar_colegio.sql',
  // 0018: cola de purga de colegios con baja solicitada.
  '0018_colegios_pendientes_eliminacion.sql',
  // 0019: flag de cambio de contraseña del nivel plataforma.
  '0019_plataforma_debe_cambiar_password.sql',
  // 0020: coherencia estado/deleted_at (M-03) y check constraint.
  '0020_colegios_eliminacion_coherente.sql',
  // 0021: cola de solicitudes de recuperación (login público → panel admin).
  '0021_solicitudes_recuperacion.sql',
  // 0022: foto del SUPER_ADMIN en `plataforma_usuarios.foto_url`.
  '0022_plataforma_foto_perfil.sql',
  // 0023: se retira el estado PRUEBA; los colegios nacen ACTIVO.
  '0023_sin_estado_prueba.sql',
  // 0024: un solo admin activo, historial del actor y recuperación de admin.
  '0024_reglas_admin.sql',
  // 0025: correo de contacto y enlaces mágicos de recuperación.
  '0025_recuperacion_enlaces.sql',
  // 0026: folio automático `AAAA-000001` (único por colegio) y normalización
  // de los consecutivos existentes. Idempotente: solo actúa si sigue nullable.
  '0026_consecutivo_automatico.sql',
  // 0027: estado de anulación del certificado y coherencia con la fecha.
  '0027_certificados_anulacion.sql',
  // 0028: `recordar` en sesiones y la vista `sesiones_auth` que lo expone.
  '0028_sesiones_recordar.sql',
];

try {
  for (const archivo of ARCHIVOS) {
    const contenido = readFileSync(join(here, '..', 'sql', archivo), 'utf8');
    await sql.unsafe(contenido);
    console.log(`✔ aplicado: sql/${archivo}`);
  }
  const [{ count }] = await sql`SELECT count(*)::int AS count FROM permisos`;
  console.log(`✔ permisos en el catálogo: ${count}`);
  console.log('RLS + seed aplicados correctamente.');
} catch (err) {
  console.error('✘ Error aplicando RLS/seed:', err.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
