/**
 * Usuarios (e2e) — BD real. Cubre:
 *  - aislamiento multi-tenant (RLS): nunca se ven usuarios de otro colegio
 *  - permisos granulares (usuarios.ver / crear / editar)
 *  - reglas: admin único, no auto-desactivarse, dominio institucional
 *  - contraseña temporal: se devuelve una vez, obliga cambio y revoca sesiones
 */
import { randomInt } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  auditLog,
  colegios,
  permisos,
  sesiones,
  usuarios,
  usuariosPermisos,
  withTenant,
  type Database,
  type TenantContext,
} from '@eduplatform/database';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../app.setup';
import { DATABASE } from '../../../shared/database.module';
import { SIN_COLEGIO_ID } from '../../../shared/platform-context';
import { LoginAttemptsService } from '../../auth/login-attempts.service';

const PASSWORD_ADMIN = 'AdminSegura123';
const PASSWORD_STAFF = 'StaffSegura123';

const platformCtx: TenantContext = { colegioId: SIN_COLEGIO_ID, isPlatformAdmin: true };

describe('Usuarios (e2e)', () => {
  let app: INestApplication;
  let db: Database;

  async function canjearEnlace(enlace: string, passwordNueva: string): Promise<void> {
    const token = new URL(enlace).searchParams.get('token');
    expect(token).toBeTruthy();
    const r = await request(app.getHttpServer())
      .post('/api/auth/recuperar-password')
      .send({ token, passwordNueva });
    expect(r.status).toBe(200);
  }

  // Sufijo aleatorio: varios specs corren en hilos en paralelo y con
  // `Date.now()` compartían milisegundo (choque de codigo_dane/codigo).
  const sufijo = String(randomInt(0, 100_000_000)).padStart(8, '0');
  const codigoA = `usr-a-${sufijo}`;
  const sinDatosEmail = `sin-datos@${codigoA}`;
  const codigoB = `usr-b-${sufijo}`;

  let colegioAId = '';
  let colegioBId = '';
  let adminAId = '';
  let adminEmail = '';
  let lectorEmail = '';
  let gestorEmail = '';
  let portalEmail = '';
  let adminBEmail = '';

  async function login(usuario: string, password: string) {
    const agente = request.agent(app.getHttpServer());
    await agente.post('/api/auth/login').send({ usuario, password }).expect(200);
    return agente;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = moduleRef.get<Database>(DATABASE);

    const hashAdmin = await bcrypt.hash(PASSWORD_ADMIN, 4);
    const hashStaff = await bcrypt.hash(PASSWORD_STAFF, 4);

    await withTenant(db, platformCtx, async (tx) => {
      const creados = await tx
        .insert(colegios)
        .values([
          {
            nombre: 'Colegio Usuarios A',
            codigoDane: `3${sufijo}000`,
            codigo: codigoA,
            municipio: 'Plato',
            departamento: 'Magdalena',
            email: `contacto@${codigoA}`,
            calendario: 'A',
            estado: 'ACTIVO',
          },
          {
            nombre: 'Colegio Usuarios B',
            codigoDane: `4${sufijo}000`,
            codigo: codigoB,
            municipio: 'Plato',
            departamento: 'Magdalena',
            email: `contacto@${codigoB}`,
            calendario: 'A',
            estado: 'ACTIVO',
          },
        ])
        .returning({ id: colegios.id });
      const [cA, cB] = creados;
      if (cA === undefined || cB === undefined) throw new Error('Fixtures: colegios');
      colegioAId = cA.id;
      colegioBId = cB.id;

      adminEmail = `admin@${codigoA}`;
      lectorEmail = `lector@${codigoA}`;
      gestorEmail = `gestor@${codigoA}`;
      portalEmail = `portal@${codigoA}`;
      adminBEmail = `admin@${codigoB}`;

      const creadosUsuarios = await tx
        .insert(usuarios)
        .values([
          {
            colegioId: colegioAId,
            usuario: adminEmail,
            passwordHash: hashAdmin,
            nombres: 'Admin',
            apellidos: 'A',
            tipoDocumento: 'CC',
            numeroDocumento: `81${sufijo}1`,
            esAdmin: true,
            debeCambiarPassword: false,
          },
          {
            colegioId: colegioAId,
            usuario: sinDatosEmail,
            passwordHash: hashStaff,
            esAdmin: false,
            debeCambiarPassword: true,
          },
          {
            colegioId: colegioAId,
            usuario: lectorEmail,
            passwordHash: hashStaff,
            nombres: 'Lector',
            apellidos: 'A',
            tipoDocumento: 'CC',
            numeroDocumento: `81${sufijo}2`,
            debeCambiarPassword: false,
          },
          {
            colegioId: colegioAId,
            usuario: gestorEmail,
            passwordHash: hashStaff,
            nombres: 'Gestor',
            apellidos: 'A',
            tipoDocumento: 'CC',
            numeroDocumento: `81${sufijo}3`,
            debeCambiarPassword: false,
          },
          {
            colegioId: colegioAId,
            usuario: portalEmail,
            passwordHash: hashStaff,
            nombres: 'Portal',
            apellidos: 'A',
            tipoDocumento: 'CC',
            numeroDocumento: `81${sufijo}4`,
            debeCambiarPassword: false,
          },
          {
            colegioId: colegioBId,
            usuario: adminBEmail,
            passwordHash: hashAdmin,
            nombres: 'Admin',
            apellidos: 'B',
            tipoDocumento: 'CC',
            numeroDocumento: `82${sufijo}1`,
            esAdmin: true,
            debeCambiarPassword: false,
          },
        ])
        .returning({ id: usuarios.id, usuario: usuarios.usuario });
      const adminA = creadosUsuarios.find((u) => u.usuario === adminEmail);
      if (adminA === undefined) throw new Error('Fixtures: admin A');
      adminAId = adminA.id;

      // Catálogo real de permisos (seed) → asignaciones por usuario.
      const catalogo = await tx.select({ id: permisos.id, codigo: permisos.codigo }).from(permisos);
      const idDe = (codigo: string): string => {
        const fila = catalogo.find((p) => p.codigo === codigo);
        if (fila === undefined) throw new Error(`Fixtures: permiso ${codigo}`);
        return fila.id;
      };
      const idUsuario = (usuario: string): string => {
        const fila = creadosUsuarios.find((u) => u.usuario === usuario);
        if (fila === undefined) throw new Error(`Fixtures: usuario ${usuario}`);
        return fila.id;
      };

      await tx.insert(usuariosPermisos).values([
        {
          colegioId: colegioAId,
          usuarioId: idUsuario(lectorEmail),
          permisoId: idDe('usuarios.ver'),
        },
        {
          colegioId: colegioAId,
          usuarioId: idUsuario(gestorEmail),
          permisoId: idDe('usuarios.ver'),
        },
        {
          colegioId: colegioAId,
          usuarioId: idUsuario(gestorEmail),
          permisoId: idDe('usuarios.crear'),
        },
        {
          colegioId: colegioAId,
          usuarioId: idUsuario(gestorEmail),
          permisoId: idDe('usuarios.editar'),
        },
        {
          colegioId: colegioAId,
          usuarioId: idUsuario(portalEmail),
          permisoId: idDe('portal.consultar'),
        },
      ]);
    });
  }, 30000);

  afterAll(async () => {
    // Sin fixtures creados no hay nada que borrar (evita uuid '' en los deletes).
    if (colegioAId !== '') {
      await withTenant(db, platformCtx, async (tx) => {
        await tx.delete(auditLog).where(eq(auditLog.colegioId, colegioAId));
        await tx.delete(auditLog).where(eq(auditLog.colegioId, colegioBId));
        await tx.delete(sesiones).where(eq(sesiones.colegioId, colegioAId));
        await tx.delete(sesiones).where(eq(sesiones.colegioId, colegioBId));
        await tx.delete(usuariosPermisos).where(eq(usuariosPermisos.colegioId, colegioAId));
        await tx.delete(usuariosPermisos).where(eq(usuariosPermisos.colegioId, colegioBId));
        await tx.delete(usuarios).where(eq(usuarios.colegioId, colegioAId));
        await tx.delete(usuarios).where(eq(usuarios.colegioId, colegioBId));
        await tx.delete(colegios).where(eq(colegios.id, colegioAId));
        await tx.delete(colegios).where(eq(colegios.id, colegioBId));
      });
    }
    await app.close();
  }, 30000);

  it('sin sesión → 401', async () => {
    const res = await request(app.getHttpServer()).get('/api/usuarios');
    expect(res.status).toBe(401);
  });

  it('lista solo los usuarios del colegio de la sesión (RLS) y exige usuarios.ver', async () => {
    const agente = await login(lectorEmail, PASSWORD_STAFF);
    const res = await agente.get('/api/usuarios');
    expect(res.status).toBe(200);
    const emails = (res.body.data.items as Array<{ usuario: string }>).map((u) => u.usuario);
    expect(emails).toContain(adminEmail);
    expect(emails).toContain(lectorEmail);
    expect(emails).not.toContain(adminBEmail);
    expect(res.body.data.total).toBe(5);
  });

  it('sin usuarios.ver → 403 (audita PERMISSION_DENIED)', async () => {
    const agente = await login(portalEmail, PASSWORD_STAFF);
    const res = await agente.get('/api/usuarios');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('catálogo de permisos: 37 códigos agrupados por módulo', async () => {
    const agente = await login(lectorEmail, PASSWORD_STAFF);
    const res = await agente.get('/api/usuarios/permisos');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(37);
    expect(res.body.data[0]).toHaveProperty('codigo');
    expect(res.body.data[0]).toHaveProperty('modulo');
  });

  it('admin crea usuario con contraseña temporal válida para entrar', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const emailNuevo = `nuevo@${codigoA}`;
    const res = await agente.post('/api/usuarios').send({
      nombres: 'Nuevo',
      apellidos: 'Docente',
      usuario: emailNuevo,
      tipoDocumento: 'CC',
      numeroDocumento: `83${sufijo}1`,
      permisos: ['calificaciones.editar'],
    });

    expect(res.status).toBe(201);
    expect(res.body.data.usuario).toMatchObject({
      usuario: emailNuevo,
      activo: true,
      debeCambiarPassword: true,
      esAdmin: false,
    });
    expect(res.body.data.usuario.permisos).toEqual(['calificaciones.editar']);

    const temporal = res.body.data.passwordTemporal as string;
    expect(temporal).toHaveLength(12);
    expect(temporal).toMatch(/[A-Z]/);
    expect(temporal).toMatch(/[a-z]/);
    expect(temporal).toMatch(/[0-9]/);
    expect(temporal).toMatch(/[!@#$%&*]/);

    // La temporal sirve para entrar, pero obliga a cambiarla.
    const agenteNuevo = request.agent(app.getHttpServer());
    const loginNuevo = await agenteNuevo
      .post('/api/auth/login')
      .send({ usuario: emailNuevo, password: temporal });
    expect(loginNuevo.status).toBe(200);
    expect(loginNuevo.body.data.usuario.debeCambiarPassword).toBe(true);

    // Auditoría del alta.
    const eventos = await withTenant(db, platformCtx, (tx) =>
      tx
        .select({ accion: auditLog.accion, entidad: auditLog.entidad })
        .from(auditLog)
        .where(eq(auditLog.entidadId, res.body.data.usuario.id as string)),
    );
    expect(eventos.some((e) => e.accion === 'CREATE' && e.entidad === 'usuarios')).toBe(true);
  });

  it('completa con el código del colegio un usuario que no lo trae', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const res = await agente.post('/api/usuarios').send({
      nombres: 'Portero',
      apellidos: 'Garcia',
      usuario: 'portero.garcia',
      tipoDocumento: 'CC',
      numeroDocumento: `83${sufijo}2`,
      permisos: ['portal.consultar'],
    });

    expect(res.status).toBe(201);
    // Sin `@` el servidor añade el código: es lo que resuelve el colegio al entrar.
    expect(res.body.data.usuario).toMatchObject({
      usuario: `portero.garcia@${codigoA}`,
      activo: true,
    });
  });

  it('rechaza dos cuentas que solo difieren en la caja', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const crear = (usuario: string, documento: string) =>
      agente.post('/api/usuarios').send({
        nombres: 'Caja',
        apellidos: 'Prueba',
        usuario,
        tipoDocumento: 'CC',
        numeroDocumento: documento,
        permisos: ['portal.consultar'],
      });

    const primero = await crear(`Caja.${sufijo}@${codigoA}`, `84${sufijo}1`);
    expect(primero.status).toBe(201);
    const segundo = await crear(`caja.${sufijo}@${codigoA}`, `84${sufijo}2`);
    expect(segundo.status).toBe(409);
  });

  it('editar una cuenta sin datos personales no rompe (solo documento)', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const lista = await agente.get('/api/usuarios?limit=100').expect(200);
    const sinDatos = (lista.body.data.items as Array<{ id: string; usuario: string }>).find(
      (u) => u.usuario === sinDatosEmail,
    );
    if (sinDatos === undefined) throw new Error('Fixtures: cuenta sin datos no encontrada');

    const res = await agente
      .patch(`/api/usuarios/${sinDatos.id}`)
      .send({ numeroDocumento: `99${sufijo}` });

    expect(res.status).toBe(200);
    // La respuesta del PATCH es el usuario listado, sin envoltorio extra.
    expect(res.body.data.numeroDocumento).toBe(`99${sufijo}`);
    expect(res.body.data.nombres).toBe('');
  });

  it('rechaza correo duplicado (409)', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const res = await agente.post('/api/usuarios').send({
      nombres: 'Duplicado',
      apellidos: 'Docente',
      usuario: lectorEmail,
      tipoDocumento: 'CC',
      numeroDocumento: `83${sufijo}3`,
      permisos: ['portal.consultar'],
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_EXISTS');
  });

  it('solo un admin puede crear otro admin (gestor recibe 403)', async () => {
    const agente = await login(gestorEmail, PASSWORD_STAFF);
    const res = await agente.post('/api/usuarios').send({
      nombres: 'Otro',
      apellidos: 'Admin',
      usuario: `admin2@${codigoA}`,
      tipoDocumento: 'CC',
      numeroDocumento: `83${sufijo}4`,
      esAdmin: true,
    });
    expect(res.status).toBe(403);
  });

  it('no puede desactivar su propia cuenta', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const res = await agente.patch(`/api/usuarios/${adminAId}`).send({ activo: false });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
  });

  it('reemplaza permisos y el detalle los refleja', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const lista = await agente.get('/api/usuarios');
    const lector = (lista.body.data.items as Array<{ id: string; usuario: string }>).find(
      (u) => u.usuario === lectorEmail,
    );
    if (lector === undefined) throw new Error('lector no encontrado');

    const res = await agente
      .put(`/api/usuarios/${lector.id}/permisos`)
      .send({ permisos: ['usuarios.ver', 'calificaciones.ver_todas'] });
    expect(res.status).toBe(200);
    expect(res.body.data.permisos).toEqual(['calificaciones.ver_todas', 'usuarios.ver']);

    const detalle = await agente.get(`/api/usuarios/${lector.id}`);
    expect(detalle.body.data.permisos).toContain('calificaciones.ver_todas');
  });

  it('rechaza permisos inexistentes en el catálogo', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const lista = await agente.get('/api/usuarios');
    const gestor = (lista.body.data.items as Array<{ id: string; usuario: string }>).find(
      (u) => u.usuario === gestorEmail,
    );
    if (gestor === undefined) throw new Error('gestor no encontrado');
    const res = await agente
      .put(`/api/usuarios/${gestor.id}/permisos`)
      .send({ permisos: ['hackear.todo'] });
    expect(res.status).toBe(400);
    expect(res.body.error.details.permisos).toContain('hackear.todo');
  });

  it('reset de contraseña: invalida la anterior y revoca las sesiones activas', async () => {
    // El lector tiene una sesión abierta antes del reset.
    const agenteLector = await login(lectorEmail, PASSWORD_STAFF);
    expect((await agenteLector.get('/api/auth/me')).status).toBe(200);

    const admin = await login(adminEmail, PASSWORD_ADMIN);
    const lista = await admin.get('/api/usuarios');
    const lector = (lista.body.data.items as Array<{ id: string; usuario: string }>).find(
      (u) => u.usuario === lectorEmail,
    );
    if (lector === undefined) throw new Error('lector no encontrado');

    const reset = await admin.post(`/api/usuarios/${lector.id}/reset-password`);
    expect(reset.status).toBe(200);
    expect(reset.body.data.passwordTemporal).toBeUndefined();
    expect(reset.body.data.enlace).toContain('/recuperar-password?token=');

    // La sesión previa quedó revocada.
    const meViejo = await agenteLector.get('/api/auth/me');
    expect(meViejo.status).toBe(401);

    // La contraseña anterior ya no sirve; el enlace permite crear una nueva.
    const vieja = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: lectorEmail, password: PASSWORD_STAFF });
    expect(vieja.status).toBe(401);

    const nueva = 'ClaveNuevaLector123!';
    await canjearEnlace(String(reset.body.data.enlace), nueva);
    const nuevaLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: lectorEmail, password: nueva });
    expect(nuevaLogin.status).toBe(200);
    expect(nuevaLogin.body.data.usuario.debeCambiarPassword).toBe(false);
  });

  it('no permite resetear la propia contraseña desde este módulo', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const res = await agente.post(`/api/usuarios/${adminAId}/reset-password`);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('Cambiar contraseña');
  });

  it('rechaza un identificador con un sufijo que no es el código del colegio', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const crear = (usuario: string, documento: string) =>
      agente.post('/api/usuarios').send({
        nombres: 'Sufijo',
        apellidos: 'Ajeno',
        usuario,
        tipoDocumento: 'CC',
        numeroDocumento: documento,
        permisos: ['portal.consultar'],
      });

    // Antes se creaba (201) una cuenta que después no podía entrar: el login
    // resuelve el colegio por el sufijo.
    for (const [usuario, documento] of [
      ['correo.ajeno@gmail.com', `86${sufijo}1`],
      [`ajeno@otro-colegio`, `86${sufijo}2`],
    ] as const) {
      const res = await crear(usuario, documento);
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain(`@${codigoA}`);
    }

    // El mismo identificador con el código correcto sí entra.
    const ok = await crear(`sufijo.ok@${codigoA}`, `86${sufijo}3`);
    expect(ok.status).toBe(201);
  });

  it('un gestor con usuarios.editar no puede resetear contraseñas ni renombrar cuentas', async () => {
    const gestor = await login(gestorEmail, PASSWORD_STAFF);
    const lista = await gestor.get('/api/usuarios');
    const lector = (lista.body.data.items as Array<{ id: string; usuario: string }>).find(
      (u) => u.usuario === lectorEmail,
    );
    if (lector === undefined) throw new Error('lector no encontrado');

    // Resetear equivale a suplantar: se reserva al administrador.
    const reset = await gestor.post(`/api/usuarios/${lector.id}/reset-password`);
    expect(reset.status).toBe(403);

    // Renombrar deja fuera al dueño de la cuenta: también.
    const renombrar = await gestor
      .patch(`/api/usuarios/${lector.id}`)
      .send({ usuario: `renombrado@${codigoA}` });
    expect(renombrar.status).toBe(403);
  });

  it('reset de contraseña limpia el bloqueo por intentos fallidos en memoria', async () => {
    // 5 fallos del identificador: el bloqueo vive en memoria del proceso, así
    // que se registra por el servicio en vez de con 5 peticiones (throttle).
    const attempts = app.get(LoginAttemptsService);
    for (let i = 0; i < 5; i += 1) attempts.registrarFallo(lectorEmail);

    const bloqueado = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: lectorEmail, password: 'MalaClave123' });
    expect(bloqueado.status).toBe(423);

    const admin = await login(adminEmail, PASSWORD_ADMIN);
    const lista = await admin.get('/api/usuarios');
    const lector = (lista.body.data.items as Array<{ id: string; usuario: string }>).find(
      (u) => u.usuario === lectorEmail,
    );
    if (lector === undefined) throw new Error('lector no encontrado');
    const reset = await admin.post(`/api/usuarios/${lector.id}/reset-password`);
    expect(reset.status).toBe(200);
    expect(reset.body.data.enlace).toContain('/recuperar-password?token=');

    // Con la contraseña nueva del enlace entra: sin limpiar el mapa seguiría en 423.
    const nueva = 'ClaveDesbloqueoLector123!';
    await canjearEnlace(String(reset.body.data.enlace), nueva);
    const nuevo = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: lectorEmail, password: nueva });
    expect(nuevo.status).toBe(200);
  });

  it('acepta la ñ en el identificador y en los apellidos', async () => {
    const agente = await login(adminEmail, PASSWORD_ADMIN);
    const usuarioÑ = `mmuñoz@${codigoA}`;
    const res = await agente.post('/api/usuarios').send({
      nombres: 'María',
      apellidos: 'Muñoz Peña',
      usuario: usuarioÑ,
      tipoDocumento: 'CC',
      numeroDocumento: `85${sufijo}1`,
      permisos: ['calificaciones.editar'],
    });

    expect(res.status).toBe(201);
    expect(res.body.data.usuario).toMatchObject({ usuario: usuarioÑ, apellidos: 'Muñoz Peña' });

    // La ñ no rompe ni el formato del identificador ni la resolución del
    // colegio por el sufijo: con la temporal entra sin tocar nada.
    const temporal = res.body.data.passwordTemporal as string;
    const suyo = request.agent(app.getHttpServer());
    const entrada = await suyo
      .post('/api/auth/login')
      .send({ usuario: usuarioÑ, password: temporal });
    expect(entrada.status).toBe(200);
  });

  it('el admin cambia solo su parte local y exige la contraseña actual', async () => {
    const admin = await login(adminEmail, PASSWORD_ADMIN);
    const sinActual = await admin.patch(`/api/usuarios/${adminAId}`).send({
      usuario: 'admin-renombrado',
    });
    expect(sinActual.status).toBe(400);

    const claveMala = await admin.patch(`/api/usuarios/${adminAId}`).send({
      usuario: 'admin-renombrado',
      passwordActual: 'NoEsLaActual123',
    });
    expect(claveMala.status).toBe(401);

    const nuevoLocal = 'admin-renombrado';
    const ok = await admin.patch(`/api/usuarios/${adminAId}`).send({
      usuario: nuevoLocal,
      passwordActual: PASSWORD_ADMIN,
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data.usuario).toBe(`${nuevoLocal}@${codigoA}`);

    // El login viejo deja de existir; el nuevo conserva la misma cuenta.
    const viejo = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: adminEmail, password: PASSWORD_ADMIN });
    expect(viejo.status).toBe(401);

    const nuevo = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: `${nuevoLocal}@${codigoA}`, password: PASSWORD_ADMIN });
    expect(nuevo.status).toBe(200);
  });
});
