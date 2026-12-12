/**
 * crear-colegio.mjs — alta manual de un colegio desde la línea de comandos.
 *
 * Uso:
 *   pnpm db:colegio <codigo> [--nombre "I.E.T.D. Juana Arias"] [--usuario admin@juanaArias]
 *
 * `<codigo>` es el identificador estable del colegio: arma los usuarios
 * (`admin@<codigo>`) y es lo que el login usa para resolver el colegio. Se puede
 * escribir con mayúsculas (`juanaArias`) y **no se edita nunca**; la comparación
 * es sin caja.
 *
 * Crea el colegio con lo mínimo (el resto por defaults) y su admin con una
 * contraseña temporal aleatoria que se deja en `~/.eduplatform/admin-<codigo>.txt`
 * (permisos 600) y obliga a cambiarla al entrar: la contraseña nunca se escribe
 * en la salida del comando, que puede acabar en logs. Siembra los roles base.
 *
 * No crea sedes: el wizard de onboarding empieza en el paso 1.
 * Si el código ya existe, falla sin tocar nada.
 */
import { randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const require = createRequire(
  'C:/Users/Usuario/Documents/Personal/EduPlatform/apps/api/package.json',
);
const bcrypt = require('bcrypt');

const here = dirname(fileURLToPath(import.meta.url));
/** Código: letras en cualquier caja (con ñ), números y guiones. */
const CODIGO_RE = /^[A-Za-z0-9Ññ](?:[A-Za-z0-9Ññ-]{1,30}[A-Za-z0-9Ññ])$/;

/** Contraseña temporal: 12 caracteres con mayúscula, minúscula, dígito y símbolo. */
function passwordTemporal() {
  const mayus = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const minus = 'abcdefghijkmnopqrstuvwxyz';
  const digitos = '23456789';
  const simbolos = '!@#$%&*';
  const todos = mayus + minus + digitos + simbolos;
  const uno = (juego) => juego[randomInt(juego.length)];
  const base = [uno(mayus), uno(minus), uno(digitos), uno(simbolos)];
  while (base.length < 12) base.push(uno(todos));
  // Mezcla Fisher–Yates con el RNG criptográfico (nada de Math.random).
  for (let i = base.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [base[i], base[j]] = [base[j], base[i]];
  }
  return base.join('');
}

function argumento(nombre) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

const codigo = (process.argv[2] ?? '').trim();
if (codigo.toLowerCase() === 'eduplatform') {
  console.error('«eduplatform» es el código reservado del nivel plataforma.');
  process.exit(1);
}
if (!CODIGO_RE.test(codigo)) {
  console.error(
    'Uso: pnpm db:colegio <codigo> [--nombre "..."] [--usuario "admin@<codigo>"]\n' +
      'El código debe ser 3–32 caracteres: letras (cualquier caja), números y guiones.',
  );
  process.exit(1);
}

const url =
  process.env['MIGRATOR_URL'] ??
  process.env['DATABASE_URL'] ??
  readFileSync(join(homedir(), '.eduplatform', 'neon-creds.json'), 'utf8').match(
    /postgres(?:ql)?:\/\/app_migrator[^"]+/,
  )?.[0];
if (url === undefined) {
  console.error('Falta MIGRATOR_URL (o DATABASE_URL) para crear el colegio.');
  process.exit(1);
}

const sql = postgres(url, { max: 1 });
const usuario = argumento('usuario') ?? `admin@${codigo}`;
const nombre = argumento('nombre') ?? '';
const password = passwordTemporal();

try {
  const resultado = await sql.begin(async (tx) => {
    const [choque] = await tx`
      SELECT codigo FROM colegios WHERE lower(codigo) = ${codigo.toLowerCase()} LIMIT 1
    `;
    if (choque !== undefined) {
      throw new Error(`Ya existe un colegio con el código «${codigo}».`);
    }

    const [colegio] = await tx`
      INSERT INTO colegios (codigo, nombre)
      VALUES (${codigo}, ${nombre})
      RETURNING id
    `;

    const hash = await bcrypt.hash(password, 12);
    await tx`
      INSERT INTO usuarios (colegio_id, usuario, password_hash, es_admin,
                            debe_cambiar_password, activo)
      VALUES (${colegio.id}, ${usuario}, ${hash}, true, true, true)
    `;

    // Roles base del colegio (0003 es idempotente y cubre todos los colegios).
    const rolesSql = readFileSync(join(here, '..', 'sql', '0003_roles_seed.sql'), 'utf8');
    await tx.unsafe(rolesSql);

    const [{ count }] = await tx`
      SELECT count(*)::int AS count FROM roles WHERE colegio_id = ${colegio.id}
    `;
    return { colegioId: colegio.id, roles: count };
  });

  // La contraseña temporal NO se imprime: la salida de un comando acaba en logs,
  // en el historial y en capturas. Se deja en un archivo fuera del repo, 600.
  const destino = join(homedir(), '.eduplatform', `admin-${codigo}.txt`);
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(destino, `usuario: ${usuario}\ncontraseña: ${password}\n`, { mode: 0o600 });

  console.log('\n✔ Colegio creado');
  console.log(`  id          ${resultado.colegioId}`);
  console.log(`  usuario     ${usuario}`);
  console.log(`  roles base  ${resultado.roles}`);
  console.log(`  contraseña  en ${destino} (permisos 600)`);
  console.log('\nGuárdala ahora: al entrar pedirá cambiarla.');
  console.log('El wizard de onboarding empieza en el paso 1 (no hay sede todavía).\n');
} finally {
  await sql.end({ timeout: 5 });
}
