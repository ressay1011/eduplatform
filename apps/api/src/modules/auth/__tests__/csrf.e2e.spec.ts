/**
 * CSRF e2e — la suite funcional corre con el guard relajado para no reescribir
 * cada mutación; este spec lo enciende y comprueba las dos capas:
 *   1) forma: JSON-only + Origin permitido (también en el login público);
 *   2) token ligado a la sesión, exigido en toda mutación autenticada.
 */
import { randomInt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  auditLog,
  plataformaUsuarios,
  sesiones,
  withTenant,
  type Database,
} from '@eduplatform/database';
import { CSRF_HEADER, ErrorCodes, RolPlataforma } from '@eduplatform/types';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../app.setup';
import { DATABASE } from '../../../shared/database.module';
import { platformTenantContext } from '../../../shared/platform-context';

describe('CSRF (e2e)', () => {
  let app: INestApplication;
  let db: Database;

  const sufijo = String(randomInt(0, 100_000_000)).padStart(8, '0');
  const usuario = `csrf-${sufijo}`;
  const password = 'CsrfSegura123!';
  const passwordNueva = 'CsrfNueva456!';
  const codigo = `csrf-colegio-${sufijo}`;

  let plataformaId = '';
  let csrfToken = '';
  let otroToken = '';
  let colegioId = '';
  let agent: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    process.env['CSRF_ENFORCE'] = 'true';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DATABASE);

    const hash = await bcrypt.hash(password, 4);
    const [fila] = await withTenant(db, platformTenantContext(), (tx) =>
      tx
        .insert(plataformaUsuarios)
        .values({
          usuario,
          email: `${usuario}@example.test`,
          passwordHash: hash,
          nombreCompleto: 'CSRF E2E',
          rol: RolPlataforma.SUPER_ADMIN,
          activo: true,
          debeCambiarPassword: false,
        })
        .returning({ id: plataformaUsuarios.id }),
    );
    if (fila === undefined) throw new Error('No se pudo crear el usuario de plataforma');

    plataformaId = fila.id;
    agent = request.agent(app.getHttpServer());
    const login = await agent
      .post('/api/auth/login')
      .send({ usuario: `${usuario}@eduplatform`, password });
    expect(login.status).toBe(200);
    csrfToken = String(login.body.data.csrfToken);
    expect(csrfToken.length).toBeGreaterThan(20);
  }, 30_000);

  afterAll(async () => {
    if (colegioId !== '') {
      await withTenant(db, platformTenantContext(), (tx) =>
        tx.execute(sql`select eliminar_colegio(${colegioId}::uuid)`),
      );
    }
    if (plataformaId !== '') {
      await withTenant(db, platformTenantContext(), async (tx) => {
        await tx.delete(auditLog).where(eq(auditLog.entidadId, plataformaId));
        await tx.delete(sesiones).where(eq(sesiones.plataformaUsuarioId, plataformaId));
        await tx.delete(plataformaUsuarios).where(eq(plataformaUsuarios.id, plataformaId));
      });
    }
    delete process.env['CSRF_ENFORCE'];
    await app.close();
  }, 30_000);

  it('el login devuelve el token y /me lo mantiene', async () => {
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.csrfToken).toBe(csrfToken);
  });

  it('los GET autenticados no exigen token', async () => {
    const lista = await agent.get('/api/plataforma/colegios');
    expect(lista.status).toBe(200);
  });

  it('una mutación sin token se rechaza aunque la sesión sea válida', async () => {
    const r = await agent.post('/api/plataforma/colegios').send({
      emailContacto: 'admin@test.edu.co',
      codigo: `${codigo}-sin`,
      nombre: 'No debe crearse',
    });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe(ErrorCodes.CSRF_INVALID);
  });

  it('un token que no corresponde a la sesión se rechaza', async () => {
    const r = await agent
      .post('/api/plataforma/colegios')
      .set(CSRF_HEADER, 'token-inventado')
      .send({
        emailContacto: 'admin@test.edu.co',
        codigo: `${codigo}-malo`,
        nombre: 'No debe crearse',
      });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe(ErrorCodes.CSRF_INVALID);
  });

  it('la mutación con el token de la sesión funciona', async () => {
    const r = await agent
      .post('/api/plataforma/colegios')
      .set(CSRF_HEADER, csrfToken)
      .send({ codigo, nombre: 'Colegio CSRF', emailContacto: 'admin@test.edu.co' });
    expect(r.status).toBe(201);
    colegioId = String(r.body.data.colegio.id);
    expect(colegioId).not.toBe('');
  });

  it('un Origin no permitido se rechaza incluso con token válido', async () => {
    const r = await agent
      .post('/api/plataforma/colegios')
      .set(CSRF_HEADER, csrfToken)
      .set('Origin', 'https://evil.example')
      .send({
        emailContacto: 'admin@test.edu.co',
        codigo: `${codigo}-origen`,
        nombre: 'No debe crearse',
      });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe(ErrorCodes.FORBIDDEN);
  });

  it('el login por formulario se rechaza por content-type', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/auth/login')
      .type('form')
      .send({ usuario: `${usuario}@eduplatform`, password });
    expect(r.status).toBe(415);
    expect(r.body.error.code).toBe(ErrorCodes.UNSUPPORTED_MEDIA_TYPE);
  });

  it('el login desde un origen no permitido se rechaza', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ usuario: `${usuario}@eduplatform`, password });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe(ErrorCodes.FORBIDDEN);
  });

  it('el login desde un origen permitido funciona y entrega otro token', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ usuario: `${usuario}@eduplatform`, password });
    expect(r.status).toBe(200);
    expect(typeof r.body.data.csrfToken).toBe('string');
    expect(r.body.data.csrfToken).not.toBe(csrfToken);
    otroToken = String(r.body.data.csrfToken);
  });

  it('el token de otra sesión no sirve para mutar', async () => {
    const r = await agent
      .post('/api/plataforma/colegios')
      .set(CSRF_HEADER, otroToken)
      .send({
        emailContacto: 'admin@test.edu.co',
        codigo: `${codigo}-otro-token`,
        nombre: 'No debe crearse',
      });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe(ErrorCodes.CSRF_INVALID);
  });

  it('el preflight permite el header CSRF desde el origen permitido', async () => {
    const r = await request(app.getHttpServer())
      .options('/api/plataforma/colegios')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-csrf-token');
    expect([200, 204]).toContain(r.status);
    expect(String(r.headers['access-control-allow-headers'] ?? '').toLowerCase()).toContain(
      'x-csrf-token',
    );
  });

  it('cambiar contraseña exige el token y luego funciona', async () => {
    const sinToken = await agent
      .post('/api/auth/cambiar-password')
      .send({ passwordActual: password, passwordNueva });
    expect(sinToken.status).toBe(403);
    expect(sinToken.body.error.code).toBe(ErrorCodes.CSRF_INVALID);

    const conToken = await agent
      .post('/api/auth/cambiar-password')
      .set(CSRF_HEADER, csrfToken)
      .send({ passwordActual: password, passwordNueva });
    expect(conToken.status).toBe(200);
    expect(conToken.body.data.actualizada).toBe(true);
  });

  it('logout exige el token y después la cookie deja de servir', async () => {
    const sinToken = await agent.post('/api/auth/logout');
    expect(sinToken.status).toBe(403);
    expect(sinToken.body.error.code).toBe(ErrorCodes.CSRF_INVALID);

    const conToken = await agent.post('/api/auth/logout').set(CSRF_HEADER, csrfToken);
    expect(conToken.status).toBe(200);

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(401);
  });
});
