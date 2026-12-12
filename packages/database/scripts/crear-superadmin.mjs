/**
 * crear-superadmin.mjs — alta del primer SUPER_ADMIN de la plataforma.
 *
 * Uso:
 *   pnpm db:superadmin <usuario> --email <email> [--nombre "Nombre completo"]
 *
 * El SUPER_ADMIN entra por el MISMO login que los colegios, con el código
 * reservado `eduplatform`: `<usuario>@eduplatform`. `<usuario>` es la parte
 * local (minúsculas, letras/números/./_/-), no el correo.
 *
 * La contraseña temporal se genera con `randomInt`, se guarda HASHEADA
 * (bcrypt 12) y se deja en `~/.eduplatform/superadmin-<usuario>.txt` con
 * permisos 600. Nunca se imprime: la salida de un comando acaba en logs.
 * Si el usuario o el email ya existen, falla sin tocar nada.
 */
import { randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import postgres from 'postgres';

const require = createRequire(
  'C:/Users/Usuario/Documents/Personal/EduPlatform/apps/api/package.json',
);
const bcrypt = require('bcrypt');

/** Parte local del login: 3–32, sin arrobas ni espacios. */
const USUARIO_RE = /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  // Fisher–Yates con el RNG criptográfico (nada de Math.random).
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

const usuario = (process.argv[2] ?? '').trim().toLowerCase();
const email = (argumento('email') ?? '').trim().toLowerCase();
const nombre = (argumento('nombre') ?? usuario).trim();

if (!USUARIO_RE.test(usuario) || !EMAIL_RE.test(email) || nombre === '') {
  console.error(
    'Uso: pnpm db:superadmin <usuario> --email <email> [--nombre "..."]\n' +
      'El usuario es la parte local del login (3–32: letras minúsculas, números, ., _, -).',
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
  console.error('Falta MIGRATOR_URL (o DATABASE_URL) para crear el SUPER_ADMIN.');
  process.exit(1);
}

const sql = postgres(url, { max: 1 });
const password = passwordTemporal();

try {
  const fila = await sql.begin(async (tx) => {
    // La tabla de plataforma tiene RLS propia: se activa el contexto de
    // plataforma solo dentro de esta transacción.
    await tx`select set_config('app.is_platform_admin', 'true', true)`;

    const [choque] = await tx`
      SELECT id FROM plataforma_usuarios
      WHERE lower(usuario) = ${usuario} OR lower(email) = ${email}
      LIMIT 1
    `;
    if (choque !== undefined) {
      throw new Error(`Ya existe un SUPER_ADMIN con ese usuario o email (${choque.id}).`);
    }

    const hash = await bcrypt.hash(password, 12);
    const [creado] = await tx`
      INSERT INTO plataforma_usuarios (usuario, email, password_hash, nombre_completo, rol, activo,
                                      debe_cambiar_password)
      VALUES (${usuario}, ${email}, ${hash}, ${nombre}, 'SUPER_ADMIN', true, true)
      RETURNING id
    `;
    return creado;
  });

  // La contraseña temporal NO se imprime: solo se deja en un archivo 600.
  const destino = join(homedir(), '.eduplatform', `superadmin-${usuario}.txt`);
  mkdirSync(dirname(destino), { recursive: true });
  writeFileSync(
    destino,
    `login: ${usuario}@eduplatform\nemail: ${email}\ncontraseña: ${password}\n`,
    { mode: 0o600 },
  );

  console.log('\n✔ SUPER_ADMIN creado');
  console.log(`  id          ${fila.id}`);
  console.log(`  login       ${usuario}@eduplatform`);
  console.log(`  email       ${email}`);
  console.log(`  contraseña  en ${destino} (permisos 600)`);
  console.log('\nGuárdala en un lugar seguro. No hay recuperación por correo.\n');
} finally {
  await sql.end({ timeout: 5 });
}
