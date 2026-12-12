/**
 * E2E de la consola de plataforma — corre contra la base real (docker).
 *
 * Cubre el ciclo completo del SUPER_ADMIN: crear colegio + admin con temporal,
 * listar, resetear, recuperar al admin desde plataforma, suspender/reactivar y
 * la baja del colegio; y los dos cruces de nivel (colegio no entra a
 * plataforma, plataforma no entra a colegio).
 */
import { randomInt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import {
  auditLog,
  colegios,
  plataformaUsuarios,
  roles,
  rolesPermisos,
  sesiones,
  solicitudesRecuperacion,
  usuarios,
  usuariosPermisos,
  withTenant,
  type Database,
} from '@eduplatform/database';
import { RolPlataforma } from '@eduplatform/types';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../app.setup';
import { DATABASE } from '../../../shared/database.module';
import { platformTenantContext } from '../../../shared/platform-context';
import { LoginAttemptsService } from '../../auth/login-attempts.service';
import { RecuperacionService } from '../../recuperacion/recuperacion.service';

describe('Plataforma (e2e)', () => {
  let app: INestApplication;
  let db: Database;

  const sufijo = String(randomInt(0, 100_000_000)).padStart(8, '0');
  const codigo = `e2e-plat-${sufijo}`;
  const emailSuper = `super-${sufijo}@example.com`;
  const usuarioSuper = `super-${sufijo}`;
  const passwordSuper = 'SuperSegura123!';

  /** Expiración absoluta de la cookie de sesión, en epoch ms. */
  function expiracionDeSesion(headers: Record<string, unknown>): number {
    const raw = headers['set-cookie'];
    if (!Array.isArray(raw)) throw new Error('La respuesta no trae Set-Cookie');
    const cookie = raw.map(String).find((c) => c.startsWith('eduplatform_sesion='));
    if (cookie === undefined) throw new Error('La respuesta no trae la cookie de sesión');
    const match = cookie.match(/Expires=([^;]+)/i);
    if (match?.[1] === undefined) throw new Error('La cookie no trae Expires');
    const valor = Date.parse(match[1]);
    if (!Number.isFinite(valor)) throw new Error('Expires inválido');
    return valor;
  }

  let plataformaId = '';
  let colegioId = '';
  let colegioBorrarId = '';
  let passwordAdmin = '';
  let adminReemplazo = '';
  let temporalReemplazo = '';
  let agentPlat: ReturnType<typeof request.agent>;
  let agentColegio: ReturnType<typeof request.agent>;

  async function canjearEnlace(enlace: string, passwordNueva: string): Promise<void> {
    const token = new URL(enlace).searchParams.get('token');
    expect(token).toBeTruthy();
    const r = await request(app.getHttpServer())
      .post('/api/auth/recuperar-password')
      .send({ token, passwordNueva });
    expect(r.status).toBe(200);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DATABASE);

    const hash = await bcrypt.hash(passwordSuper, 4);
    const [plataforma] = await withTenant(db, platformTenantContext(), (tx) =>
      tx
        .insert(plataformaUsuarios)
        .values({
          email: emailSuper,
          usuario: usuarioSuper,
          passwordHash: hash,
          debeCambiarPassword: true,
          nombreCompleto: 'Super E2E',
          rol: RolPlataforma.SUPER_ADMIN,
          activo: true,
        })
        .returning({ id: plataformaUsuarios.id }),
    );
    if (plataforma === undefined) throw new Error('No se pudo crear el SUPER_ADMIN de prueba');
    plataformaId = plataforma.id;

    agentPlat = request.agent(app.getHttpServer());
    const login = await agentPlat
      .post('/api/auth/login')
      .send({ usuario: `${usuarioSuper}@eduplatform`, password: passwordSuper });
    expect(login.status).toBe(200);
    agentColegio = request.agent(app.getHttpServer());
  });

  it('rememberMe no alarga la sesión de plataforma', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        usuario: `${usuarioSuper}@eduplatform`,
        password: passwordSuper,
        rememberMe: true,
      });
    expect(res.status).toBe(200);

    const restante = expiracionDeSesion(res.headers) - Date.now();
    expect(restante).toBeGreaterThan(11 * 60 * 60 * 1000);
    expect(restante).toBeLessThan(12 * 60 * 60 * 1000 + 60_000);
  });

  it('una sesión de plataforma refresca su actividad como la de colegio', async () => {
    // O-01: el camino de plataforma no tocaba `ultima_actividad_en`; una
    // sesión en uso se cerraba al minuto 60. Se envejece 10 min (dentro de la
    // ventana), se hace un request y se comprueba que la fecha se refrescó.
    const antes = new Date(Date.now() - 10 * 60 * 1000);
    await withTenant(db, platformTenantContext(), (tx) =>
      tx
        .update(sesiones)
        .set({ ultimaActividadEn: antes })
        .where(eq(sesiones.plataformaUsuarioId, plataformaId)),
    );

    const me = await agentPlat.get('/api/auth/me');
    expect(me.status).toBe(200);

    const filas = await withTenant(db, platformTenantContext(), (tx) =>
      tx
        .select({ ultimaActividadEn: sesiones.ultimaActividadEn })
        .from(sesiones)
        .where(eq(sesiones.plataformaUsuarioId, plataformaId)),
    );
    const masReciente = Math.max(...filas.map((f) => f.ultimaActividadEn.getTime()));
    expect(masReciente).toBeGreaterThan(antes.getTime() + 60_000);
  });

  it('B-02: el SUPER_ADMIN entra con su contraseña aunque el identificador esté bloqueado', async () => {
    const identificador = `${usuarioSuper}@eduplatform`;
    app.get(LoginAttemptsService).limpiar(identificador);

    for (let i = 0; i < 5; i += 1) {
      const fallo = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ usuario: identificador, password: 'Incorrecta999!' });
      expect(fallo.status).toBe(401);
    }

    const bloqueado = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: identificador, password: 'Incorrecta999!' });
    expect(bloqueado.status).toBe(423);

    const correcto = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: identificador, password: passwordSuper });
    expect(correcto.status).toBe(200);
  });

  afterAll(async () => {
    await withTenant(db, platformTenantContext(), async (tx) => {
      if (colegioId !== '') {
        await tx.delete(auditLog).where(eq(auditLog.colegioId, colegioId));
        await tx.delete(sesiones).where(eq(sesiones.colegioId, colegioId));
        await tx.delete(usuariosPermisos).where(eq(usuariosPermisos.colegioId, colegioId));
        await tx.delete(usuarios).where(eq(usuarios.colegioId, colegioId));
        await tx.delete(rolesPermisos).where(eq(rolesPermisos.colegioId, colegioId));
        await tx.delete(roles).where(eq(roles.colegioId, colegioId));
        await tx.delete(colegios).where(eq(colegios.id, colegioId));
      }
      if (colegioBorrarId !== '') {
        await tx.delete(auditLog).where(eq(auditLog.colegioId, colegioBorrarId));
        await tx.delete(sesiones).where(eq(sesiones.colegioId, colegioBorrarId));
        await tx.delete(usuariosPermisos).where(eq(usuariosPermisos.colegioId, colegioBorrarId));
        await tx.delete(usuarios).where(eq(usuarios.colegioId, colegioBorrarId));
        await tx.delete(rolesPermisos).where(eq(rolesPermisos.colegioId, colegioBorrarId));
        await tx.delete(roles).where(eq(roles.colegioId, colegioBorrarId));
        await tx.delete(colegios).where(eq(colegios.id, colegioBorrarId));
      }
      if (plataformaId !== '') {
        await tx.delete(auditLog).where(eq(auditLog.entidadId, plataformaId));
        await tx.delete(sesiones).where(eq(sesiones.plataformaUsuarioId, plataformaId));
        await tx.delete(plataformaUsuarios).where(eq(plataformaUsuarios.id, plataformaId));
      }
    });
    await app.close();
  });

  it('obliga a cambiar la contraseña temporal antes de usar la consola', async () => {
    const bloqueado = await agentPlat.get('/api/plataforma/colegios');
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const cambio = await agentPlat
      .post('/api/auth/cambiar-password')
      .send({ passwordNueva: 'NuevaSuper123!' });
    expect(cambio.status).toBe(200);

    const me = await agentPlat.get('/api/auth/me');
    expect(me.body.data.plataformaUsuario.debeCambiarPassword).toBe(false);

    const viejo = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: `${usuarioSuper}@eduplatform`, password: passwordSuper });
    expect(viejo.status).toBe(401);

    const nuevo = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: `${usuarioSuper}@eduplatform`, password: 'NuevaSuper123!' });
    expect(nuevo.status).toBe(200);
  });

  it('actualiza el perfil del SUPER_ADMIN y persiste la foto', async () => {
    const foto =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const emailNuevo = `perfil-${sufijo}@example.com`;
    const r = await agentPlat.patch('/api/plataforma/perfil').send({
      nombreCompleto: 'Super Perfil',
      email: emailNuevo,
      fotoDataUrl: foto,
    });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({
      nombreCompleto: 'Super Perfil',
      email: emailNuevo,
      fotoUrl: foto,
    });

    const me = await agentPlat.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.plataformaUsuario).toMatchObject({
      nombreCompleto: 'Super Perfil',
      email: emailNuevo,
      fotoUrl: foto,
    });

    const sinFoto = await agentPlat.patch('/api/plataforma/perfil').send({
      nombreCompleto: 'Super Perfil',
      email: emailNuevo,
      fotoDataUrl: null,
    });
    expect(sinFoto.status).toBe(200);
    expect(sinFoto.body.data.fotoUrl).toBeNull();
  });

  it('rechaza una foto con MIME declarado falso y un correo inválido', async () => {
    const fotoFalsa = await agentPlat.patch('/api/plataforma/perfil').send({
      nombreCompleto: 'Super Perfil',
      email: `perfil-${sufijo}@example.com`,
      fotoDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    });
    expect(fotoFalsa.status).toBe(400);
    expect(fotoFalsa.body.error.code).toBe('VALIDATION_ERROR');

    const correoInvalido = await agentPlat.patch('/api/plataforma/perfil').send({
      nombreCompleto: 'Super Perfil',
      email: 'no-es-un-correo',
    });
    expect(correoInvalido.status).toBe(400);
    expect(correoInvalido.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('una sesión de plataforma no bloquea las rutas públicas (contexto y login)', async () => {
    // Regresión: PermissionsGuard trataba cualquier cookie de plataforma como
    // una petición a ruta de colegio, incluso en @Public. Al volver atrás o
    // recargar el login, el contexto y el login devolvían 403 y no se podía
    // entrar con un usuario de colegio.
    const contexto = await agentPlat.get('/api/auth/contexto-colegio?codigo=no-existe-xyz');
    expect(contexto.status).toBe(404);

    const login = await agentPlat
      .post('/api/auth/login')
      .send({ usuario: `${usuarioSuper}@eduplatform`, password: 'NuevaSuper123!' });
    expect(login.status).toBe(200);
  });

  it('el SUPER_ADMIN ve la lista de colegios', async () => {
    const r = await agentPlat.get('/api/plataforma/colegios');
    expect(r.status).toBe(200);
    expect(Array.isArray(r.body.data.colegios)).toBe(true);
  });

  it('crea colegio + admin con temporal y siembra los 5 roles', async () => {
    const r = await agentPlat
      .post('/api/plataforma/colegios')
      .send({ codigo, nombre: 'Colegio E2E', emailContacto: 'admin@test.edu.co' });
    expect(r.status).toBe(201);
    expect(r.body.data.colegio.codigo).toBe(codigo);
    expect(r.body.data.admin.usuario).toBe(`admin@${codigo}`);
    expect(r.body.data.admin.debeCambiarPassword).toBe(true);
    expect(String(r.body.data.passwordTemporal)).toHaveLength(12);
    colegioId = r.body.data.colegio.id;
    passwordAdmin = r.body.data.passwordTemporal;

    const filas = await withTenant(db, platformTenantContext(), (tx) =>
      tx.execute(sql`select count(*)::int as n from roles where colegio_id = ${colegioId}`),
    );
    expect(Number((filas[0] as { n: number }).n)).toBe(5);
  });

  it('rechaza el código reservado de la plataforma', async () => {
    const r = await agentPlat
      .post('/api/plataforma/colegios')
      .send({ emailContacto: 'admin@test.edu.co', codigo: 'eduplatform', nombre: 'No puede ser' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rechaza un código duplicado', async () => {
    const r = await agentPlat
      .post('/api/plataforma/colegios')
      .send({ codigo, emailContacto: 'admin@test.edu.co' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('ALREADY_EXISTS');
  });

  it('el admin del colegio entra con la temporal y debe cambiarla', async () => {
    const login = await agentColegio
      .post('/api/auth/login')
      .send({ usuario: `admin@${codigo}`, password: passwordAdmin });
    expect(login.status).toBe(200);
    expect(login.body.data.usuario.debeCambiarPassword).toBe(true);
  });

  it('cruces de nivel: colegio no entra a plataforma y plataforma no entra a colegio', async () => {
    const colegioEnPlataforma = await agentColegio.get('/api/plataforma/colegios');
    expect(colegioEnPlataforma.status).toBe(403);

    const plataformaEnColegio = await agentPlat.get('/api/usuarios');
    expect(plataformaEnColegio.status).toBe(403);
  });

  it('reset de contraseña: genera un enlace, revoca la sesión y la vieja deja de servir', async () => {
    const r = await agentPlat.post(`/api/plataforma/colegios/${colegioId}/admin/reset-password`);
    expect(r.status).toBe(200);
    expect(r.body.data.enlace).toContain('/recuperar-password?token=');
    expect(r.body.data.passwordTemporal).toBeUndefined();

    const me = await agentColegio.get('/api/auth/me');
    expect(me.status).toBe(401);

    const vieja = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: `admin@${codigo}`, password: passwordAdmin });
    expect(vieja.status).toBe(401);

    const nueva = 'NuevaClaveAdmin123!';
    await canjearEnlace(String(r.body.data.enlace), nueva);

    const ok = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: `admin@${codigo}`, password: nueva });
    expect(ok.status).toBe(200);
    passwordAdmin = nueva;
  });

  it('desbloquea al admin sin cambiarle la contraseña', async () => {
    const identificador = `admin@${codigo}`;
    const intentos = app.get(LoginAttemptsService);
    intentos.limpiar(identificador);

    for (let i = 0; i < 5; i += 1) {
      const fallo = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ usuario: identificador, password: 'Incorrecta999!' });
      expect(fallo.status).toBe(401);
    }

    const bloqueado = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: identificador, password: 'Incorrecta999!' });
    expect(bloqueado.status).toBe(423);

    const leerAdmin = async (): Promise<{ bloqueado: boolean }> => {
      const lista = await agentPlat.get('/api/plataforma/colegios');
      expect(lista.status).toBe(200);
      const fila: { admin: { bloqueado: boolean } | null } | undefined =
        lista.body.data.colegios.find((colegio: { id: string }) => colegio.id === colegioId);
      if (fila === undefined || fila.admin === null) {
        throw new Error('El colegio de prueba no tiene admin');
      }
      return fila.admin;
    };

    expect((await leerAdmin()).bloqueado).toBe(true);

    const r = await agentPlat.post(`/api/plataforma/colegios/${colegioId}/admin/desbloquear`);
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ usuario: identificador, desbloqueado: true });
    expect((await leerAdmin()).bloqueado).toBe(false);

    expect(intentos.estaBloqueado(identificador)).toBe(false);

    const [fila] = await withTenant(db, platformTenantContext(), (tx) =>
      tx
        .select({
          intentosFallidos: usuarios.intentosFallidos,
          bloqueadoHasta: usuarios.bloqueadoHasta,
        })
        .from(usuarios)
        .where(and(eq(usuarios.colegioId, colegioId), eq(usuarios.esAdmin, true))),
    );
    expect(fila?.intentosFallidos).toBe(0);
    expect(fila?.bloqueadoHasta).toBeNull();
  });

  it('suspende y reactiva el colegio', async () => {
    // Calienta el contexto público y abre una sesión de colegio: las dos deben
    // cortarse en el mismo PATCH, no en el siguiente request.
    const antes = await request(app.getHttpServer()).get(
      `/api/auth/contexto-colegio?codigo=${codigo}`,
    );
    expect(antes.status).toBe(200);
    expect(antes.body.data.estado).toBe('ACTIVO');

    const sesionColegio = request.agent(app.getHttpServer());
    const loginColegio = await sesionColegio
      .post('/api/auth/login')
      .send({ usuario: `admin@${codigo}`, password: passwordAdmin });
    expect(loginColegio.status).toBe(200);

    const suspender = await agentPlat
      .patch(`/api/plataforma/colegios/${colegioId}/estado`)
      .send({ estado: 'SUSPENDIDO' });
    expect(suspender.status).toBe(200);
    expect(suspender.body.data.estado).toBe('SUSPENDIDO');

    const contexto = await request(app.getHttpServer()).get(
      `/api/auth/contexto-colegio?codigo=${codigo}`,
    );
    expect(contexto.status).toBe(200);
    expect(contexto.body.data.estado).toBe('SUSPENDIDO');

    const me = await sesionColegio.get('/api/auth/me');
    expect(me.status).toBe(401);

    const activas = await withTenant(db, platformTenantContext(), (tx) =>
      tx.execute(
        sql`select count(*)::int as n from sesiones where colegio_id = ${colegioId} and revocada_en is null`,
      ),
    );
    expect(Number((activas[0] as { n: number }).n)).toBe(0);

    const bloqueado = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: `admin@${codigo}`, password: passwordAdmin });
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.body.error.code).toBe('TENANT_INACTIVE');

    const activar = await agentPlat
      .patch(`/api/plataforma/colegios/${colegioId}/estado`)
      .send({ estado: 'ACTIVO' });
    expect(activar.status).toBe(200);

    const ok = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: `admin@${codigo}`, password: passwordAdmin });
    expect(ok.status).toBe(200);
  });

  it('no permite crear ni reemplazar al admin desde plataforma', async () => {
    const r = await agentPlat
      .post(`/api/plataforma/colegios/${colegioId}/admin`)
      .send({ usuario: `admin@${codigo}`, nombres: 'Nuevo', apellidos: 'Admin' });
    expect(r.status).toBe(404);

    // La única vía de recuperación es el reset: mismo usuario, nueva clave.
    const reset = await agentPlat.post(
      `/api/plataforma/colegios/${colegioId}/admin/reset-password`,
    );
    expect(reset.status).toBe(200);
    adminReemplazo = String(reset.body.data.usuario);
    expect(adminReemplazo.toLowerCase()).toBe(`admin@${codigo}`.toLowerCase());
    expect(reset.body.data.enlace).toContain('/recuperar-password?token=');
    temporalReemplazo = 'NuevaClaveReemplazo123!';
    await canjearEnlace(String(reset.body.data.enlace), temporalReemplazo);
    passwordAdmin = temporalReemplazo;

    const nuevo = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: adminReemplazo, password: temporalReemplazo });
    expect(nuevo.status).toBe(200);

    const lista = await agentPlat.get('/api/plataforma/colegios');
    const fila = lista.body.data.colegios.find((c: { id: string }) => c.id === colegioId) as {
      admin: { usuario: string };
    };
    expect(fila.admin.usuario.toLowerCase()).toBe(adminReemplazo.toLowerCase());
  });

  it('no permite eliminar al admin: el colegio siempre conserva uno', async () => {
    const baja = await agentPlat.delete(`/api/plataforma/colegios/${colegioId}/admin`);
    expect(baja.status).toBe(404);

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: adminReemplazo, password: temporalReemplazo });
    expect(login.status).toBe(200);

    const lista = await agentPlat.get('/api/plataforma/colegios');
    const fila = lista.body.data.colegios.find((c: { id: string }) => c.id === colegioId) as {
      admin: { usuario: string } | null;
    };
    expect(fila.admin).not.toBeNull();
    expect(fila.admin?.usuario.toLowerCase()).toBe(adminReemplazo.toLowerCase());
  });

  it('impide un segundo admin activo en el mismo colegio', async () => {
    const hash = await bcrypt.hash('Duplicado123!', 4);
    let error: unknown;
    try {
      await withTenant(db, platformTenantContext(), (tx) =>
        tx.insert(usuarios).values({
          colegioId,
          usuario: `duplicado@${codigo}`,
          passwordHash: hash,
          esAdmin: true,
          activo: true,
          debeCambiarPassword: false,
        }),
      );
    } catch (err) {
      error = err;
    }
    const codigoError =
      (error as { code?: string }).code ??
      (error as { cause?: { code?: string } }).cause?.code ??
      '';
    expect(codigoError).toBe('23505');

    const lista = await agentPlat.get('/api/plataforma/colegios');
    const filas = lista.body.data.colegios.filter((c: { id: string }) => c.id === colegioId);
    expect(filas).toHaveLength(1);
    expect(filas[0].admin.usuario.toLowerCase()).toBe(adminReemplazo.toLowerCase());
  });

  it('recupera al admin desde la cola de plataforma, no desde su colegio', async () => {
    const solicitud = await request(app.getHttpServer())
      .post('/api/auth/solicitud-recuperacion')
      .send({ usuario: adminReemplazo });
    expect(solicitud.status).toBe(202);

    // El timer del worker es poco fiable bajo Vitest (a veces el tick no llega
    // antes del sondeo). Se dispara una pasada explícita para probar la lógica
    // de clasificación sin depender del reloj; el sondeo queda como red.
    await app.get(RecuperacionService).procesarRecibidas();

    // El worker tarda INTERVALO_WORKER_MS (1.5 s); se sondea por si la suite
    // completa carga el proceso. Hasta 6 s.
    let cola = await agentPlat.get('/api/plataforma/recuperaciones');
    expect(cola.status).toBe(200);
    let pendiente = (cola.body.data as Array<{ id: string; usuario: string }>).find(
      (s) => s.usuario.toLowerCase() === adminReemplazo.toLowerCase(),
    );
    for (let intento = 0; pendiente === undefined && intento < 30; intento += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      cola = await agentPlat.get('/api/plataforma/recuperaciones');
      expect(cola.status).toBe(200);
      pendiente = (cola.body.data as Array<{ id: string; usuario: string }>).find(
        (s) => s.usuario.toLowerCase() === adminReemplazo.toLowerCase(),
      );
    }
    if (pendiente === undefined) {
      throw new Error('La solicitud no llegó a plataforma');
    }

    const [fila] = await withTenant(db, platformTenantContext(), (tx) =>
      tx
        .select({ ambito: solicitudesRecuperacion.ambito })
        .from(solicitudesRecuperacion)
        .where(eq(solicitudesRecuperacion.id, pendiente.id)),
    );
    expect(fila?.ambito).toBe('PLATAFORMA');

    const atender = await agentPlat.post(
      `/api/plataforma/recuperaciones/${pendiente.id}/restablecer`,
    );
    expect(atender.status).toBe(200);
    expect(atender.body.data.enlace).toContain('/recuperar-password?token=');
    const temporal = 'NuevaClaveCola123!';
    await canjearEnlace(String(atender.body.data.enlace), temporal);
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: adminReemplazo, password: temporal });
    expect(login.status).toBe(200);

    const despues = await agentPlat.get('/api/plataforma/recuperaciones');
    expect((despues.body.data as Array<{ id: string }>).some((s) => s.id === pendiente.id)).toBe(
      false,
    );
  }, 15_000);

  it('programa la baja, exporta, restaura y purga al vencer los 30 días', async () => {
    const codigoB = `e2e-del-${sufijo}`;
    const alta = await agentPlat
      .post('/api/plataforma/colegios')
      .send({ emailContacto: 'admin@test.edu.co', codigo: codigoB, nombre: 'Colegio que se va' });
    expect(alta.status).toBe(201);
    const idB = String(alta.body.data.colegio.id);
    colegioBorrarId = idB;
    const temporalB = String(alta.body.data.passwordTemporal);
    const loginAdmin = () =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ usuario: `admin@${codigoB}`, password: temporalB });

    expect((await loginAdmin()).status).toBe(200);

    // Confirmación incorrecta: no programa nada.
    const mal = await agentPlat.delete(`/api/plataforma/colegios/${idB}?confirmar=otro`);
    expect(mal.status).toBe(400);

    // Baja: bloquea y retiene, no borra.
    const baja = await agentPlat.delete(`/api/plataforma/colegios/${idB}?confirmar=${codigoB}`);
    expect(baja.status).toBe(200);
    expect(baja.body.data.estado).toBe('PENDIENTE_ELIMINACION');
    const eliminadoEn = new Date(baja.body.data.eliminadoEn).getTime();
    const purgaEn = new Date(baja.body.data.purgaEn).getTime();
    expect(purgaEn - eliminadoEn).toBe(30 * 24 * 60 * 60 * 1000);

    // M-03: un pendiente no puede volver a ACTIVO por PATCH; solo /restaurar
    // limpia `deleted_at`. Si no, quedaría activo pero fuera de la purga.
    const reactivar = await agentPlat
      .patch(`/api/plataforma/colegios/${idB}/estado`)
      .send({ estado: 'ACTIVO' });
    expect(reactivar.status).toBe(409);
    expect(reactivar.body.error.code).toBe('CONFLICT');

    // El admin ya no puede entrar.
    const bloqueado = await loginAdmin();
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.body.error.code).toBe('TENANT_INACTIVE');

    // Los datos siguen ahí y se exportan sin hashes ni sesiones.
    const exportacion = await agentPlat.get(`/api/plataforma/colegios/${idB}/export`);
    expect(exportacion.status).toBe(200);
    expect(String(exportacion.headers['content-disposition'])).toContain('attachment');
    expect(exportacion.body.colegio.codigo).toBe(codigoB);
    expect(exportacion.body.tablas.usuarios.length).toBeGreaterThanOrEqual(1);
    expect(exportacion.body.tablas.usuarios[0].password_hash).toBeUndefined();
    expect(exportacion.body.tablas.sesiones).toBeUndefined();
    expect(exportacion.body.totales.roles).toBe(5);

    // Restaurar dentro de la ventana.
    const restaurar = await agentPlat.post(`/api/plataforma/colegios/${idB}/restaurar`);
    expect(restaurar.status).toBe(200);
    expect(restaurar.body.data.estado).toBe('ACTIVO');
    expect((await loginAdmin()).status).toBe(200);

    // Segunda baja y purga: envejecemos la fecha 31 días.
    const baja2 = await agentPlat.delete(`/api/plataforma/colegios/${idB}?confirmar=${codigoB}`);
    expect(baja2.status).toBe(200);
    await withTenant(db, platformTenantContext(), async (tx) => {
      await tx.execute(
        sql`update colegios set deleted_at = now() - interval '31 days' where id = ${idB}::uuid`,
      );
    });

    const purga = await agentPlat.post('/api/plataforma/purgas');
    expect(purga.status).toBe(200);
    const purgado = purga.body.data.purgados.find((p: { id: string }) => p.id === idB) as
      { filas: Record<string, number> } | undefined;
    expect(purgado).toBeDefined();
    expect(purgado?.filas['roles']).toBe(5);
    colegioBorrarId = '';

    await withTenant(db, platformTenantContext(), async (tx) => {
      const cuenta = async (tabla: string): Promise<number> => {
        const r = await tx.execute(
          sql.raw(`select count(*)::int as n from "${tabla}" where colegio_id = '${idB}'`),
        );
        return (r[0] as { n: number }).n;
      };
      expect(await cuenta('usuarios')).toBe(0);
      expect(await cuenta('roles')).toBe(0);
      expect(await cuenta('sesiones')).toBe(0);
      expect(await cuenta('audit_log')).toBe(0);
      const rastro = await tx.execute(
        sql`select metadata from audit_log where entidad = 'colegios' and entidad_id = ${idB}::uuid and colegio_id is null`,
      );
      expect(rastro.length).toBeGreaterThanOrEqual(1);
    });

    const lista = await agentPlat.get('/api/plataforma/colegios');
    expect(lista.body.data.colegios.some((c: { id: string }) => c.id === idB)).toBe(false);
    expect(lista.body.data.colegios.some((c: { id: string }) => c.id === colegioId)).toBe(true);
  });
});
