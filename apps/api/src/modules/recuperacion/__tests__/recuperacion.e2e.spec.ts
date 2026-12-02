/**
 * E2E de solicitudes de recuperación: respuesta pública genérica, resolución
 * posterior y tarea visible/atendible por el admin del colegio.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomInt } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  auditLog,
  colegios,
  solicitudesRecuperacion,
  usuarios,
  withTenant,
  type Database,
} from '@eduplatform/database';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../app.setup';
import { DATABASE } from '../../../shared/database.module';
import { SIN_COLEGIO_ID } from '../../../shared/platform-context';
import { RecuperacionService } from '../recuperacion.service';
import { RecuperacionRepository } from '../recuperacion.repository';

const PASSWORD = 'AdminSegura123';
const platformCtx = { colegioId: SIN_COLEGIO_ID, isPlatformAdmin: true } as const;

describe('Recuperación de contraseña (e2e)', () => {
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

  const sufijo = String(randomInt(0, 100_000_000)).padStart(8, '0');
  const codigo = `rec-${sufijo}`;
  const adminUsuario = `admin@${codigo}`;
  const staffUsuario = `staff@${codigo}`;
  const desconocido = `nadie@${codigo}`;
  let colegioId = '';
  let staffId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = moduleRef.get<Database>(DATABASE);

    const hash = await bcrypt.hash(PASSWORD, 4);
    await withTenant(db, platformCtx, async (tx) => {
      const [colegio] = await tx
        .insert(colegios)
        .values({
          nombre: 'Colegio Recuperación E2E',
          codigoDane: `9${sufijo}000`,
          codigo,
          municipio: 'Plato',
          departamento: 'Magdalena',
          email: 'rec@e2e.co',
          calendario: 'A',
        })
        .returning({ id: colegios.id });
      if (colegio === undefined) throw new Error('Fixtures: colegio no creado');
      colegioId = colegio.id;

      const filas = await tx
        .insert(usuarios)
        .values([
          {
            colegioId,
            usuario: adminUsuario,
            passwordHash: hash,
            nombres: 'Admin',
            apellidos: 'Recuperación',
            tipoDocumento: 'CC',
            numeroDocumento: `81${sufijo}1`,
            esAdmin: true,
            debeCambiarPassword: false,
          },
          {
            colegioId,
            usuario: staffUsuario,
            passwordHash: hash,
            nombres: 'Persona',
            apellidos: 'Sin Clave',
            tipoDocumento: 'CC',
            numeroDocumento: `82${sufijo}1`,
            debeCambiarPassword: false,
          },
        ])
        .returning({ id: usuarios.id });
      if (filas[0] === undefined || filas[1] === undefined) {
        throw new Error('Fixtures: usuarios no creados');
      }
      staffId = filas[1].id;
    });
  }, 30_000);

  afterAll(async () => {
    if (colegioId !== '') {
      await withTenant(db, platformCtx, async (tx) => {
        await tx.delete(auditLog).where(eq(auditLog.colegioId, colegioId));
        await tx
          .delete(solicitudesRecuperacion)
          .where(eq(solicitudesRecuperacion.colegioId, colegioId));
        await tx.delete(usuarios).where(eq(usuarios.colegioId, colegioId));
        await tx.delete(colegios).where(eq(colegios.id, colegioId));
      });
    }
    await app.close();
  }, 30_000);

  it('responde 202 igual para una cuenta existente y para una inexistente', async () => {
    const existente = await request(app.getHttpServer())
      .post('/api/auth/solicitud-recuperacion')
      .send({ usuario: staffUsuario });
    expect(existente.status).toBe(202);
    expect(existente.body).toEqual({ success: true, data: { recibida: true } });

    // Mismo identificador dentro del cooldown: no crea una segunda fila ni
    // vuelve a disparar correo, pero la respuesta sigue siendo genérica.
    const duplicada = await request(app.getHttpServer())
      .post('/api/auth/solicitud-recuperacion')
      .send({ usuario: staffUsuario });
    expect(duplicada.status).toBe(202);
    expect(duplicada.body).toEqual({ success: true, data: { recibida: true } });

    const inexistente = await request(app.getHttpServer())
      .post('/api/auth/solicitud-recuperacion')
      .send({ usuario: desconocido });
    expect(inexistente.status).toBe(202);
    expect(inexistente.body).toEqual({ success: true, data: { recibida: true } });

    // La resolución ocurre después, fuera de la petición pública.
    await app.get(RecuperacionService).procesarRecibidas();
  });

  it('la cuenta existente queda como tarea y la inexistente se descarta', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/auth/login')
      .send({ usuario: adminUsuario, password: PASSWORD })
      .expect(200);

    const lista = await agent.get('/api/recuperacion/solicitudes');
    expect(lista.status).toBe(200);
    expect(lista.body.data).toHaveLength(1);
    expect(lista.body.data[0]).toMatchObject({
      usuarioId: staffId,
      usuario: staffUsuario,
      id: expect.any(String),
    });
    expect(lista.body.data.some((s: { usuario: string }) => s.usuario === desconocido)).toBe(false);
  });

  it('el admin restablece desde la tarea y la tarea desaparece', async () => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/auth/login')
      .send({ usuario: adminUsuario, password: PASSWORD })
      .expect(200);

    const lista = await agent.get('/api/recuperacion/solicitudes');
    const solicitud = lista.body.data[0] as { id: string };
    expect(solicitud.id).toBeTruthy();

    const reset = await agent.post(`/api/recuperacion/solicitudes/${solicitud.id}/restablecer`);
    expect(reset.status).toBe(200);
    expect(reset.body.data.passwordTemporal).toBeUndefined();
    expect(reset.body.data.enlace).toContain('/recuperar-password?token=');

    const despues = await agent.get('/api/recuperacion/solicitudes');
    expect(despues.body.data).toEqual([]);

    // La contraseña vieja ya no entra; el enlace permite crear una nueva.
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: staffUsuario, password: PASSWORD })
      .expect(401);
    const nueva = 'ClaveNuevaStaff123!';
    await canjearEnlace(String(reset.body.data.enlace), nueva);
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ usuario: staffUsuario, password: nueva })
      .expect(200);
  });

  it('respeta el cooldown aunque la solicitud anterior esté cerrada', async () => {
    const identificador = `cooldown@${codigo}`;
    await withTenant(db, platformCtx, async (tx) => {
      await tx.insert(solicitudesRecuperacion).values({
        colegioId,
        identificador,
        estado: 'DESCARTADA',
        creadaEn: new Date(),
      });
    });

    const respuesta = await request(app.getHttpServer())
      .post('/api/auth/solicitud-recuperacion')
      .send({ usuario: identificador });
    expect(respuesta.status).toBe(202);

    const filas = await withTenant(db, platformCtx, async (tx) =>
      tx
        .select({ id: solicitudesRecuperacion.id })
        .from(solicitudesRecuperacion)
        .where(eq(solicitudesRecuperacion.identificador, identificador)),
    );
    expect(filas).toHaveLength(1);
  });

  it('reclama una solicitud una sola vez entre workers concurrentes y libera reclamos vencidos', async () => {
    const identificador = `claim@${codigo}`;
    const [creada] = await withTenant(db, platformCtx, async (tx) =>
      tx
        .insert(solicitudesRecuperacion)
        .values({ colegioId, identificador, estado: 'RECIBIDA' })
        .returning({ id: solicitudesRecuperacion.id }),
    );
    const solicitudId = creada?.id;
    expect(solicitudId).toBeTruthy();

    const repo = app.get(RecuperacionRepository);
    const [primera, segunda] = await Promise.all([
      repo.reclamarRecibidas(10),
      repo.reclamarRecibidas(10),
    ]);
    const reclamadas = [...primera, ...segunda].filter((fila) => fila.id === solicitudId);
    expect(reclamadas).toHaveLength(1);

    const [reclamada] = await withTenant(db, platformCtx, async (tx) =>
      tx
        .select({
          resueltaEn: solicitudesRecuperacion.resueltaEn,
          estado: solicitudesRecuperacion.estado,
        })
        .from(solicitudesRecuperacion)
        .where(eq(solicitudesRecuperacion.id, solicitudId as string)),
    );
    expect(reclamada?.estado).toBe('RECIBIDA');
    expect(reclamada?.resueltaEn).not.toBeNull();

    await withTenant(db, platformCtx, async (tx) => {
      await tx
        .update(solicitudesRecuperacion)
        .set({ resueltaEn: new Date(Date.now() - 31 * 60_000) })
        .where(eq(solicitudesRecuperacion.id, solicitudId as string));
    });
    const liberadas = await repo.liberarReclamosVencidos(new Date());
    expect(liberadas).toBeGreaterThanOrEqual(1);

    const [liberada] = await withTenant(db, platformCtx, async (tx) =>
      tx
        .select({ resueltaEn: solicitudesRecuperacion.resueltaEn })
        .from(solicitudesRecuperacion)
        .where(eq(solicitudesRecuperacion.id, solicitudId as string)),
    );
    expect(liberada?.resueltaEn).toBeNull();
  });

  it('purga solo solicitudes cerradas antiguas y conserva las pendientes', async () => {
    const haceOchoDias = new Date(Date.now() - 8 * 24 * 60 * 60_000);
    const insertadas = await withTenant(db, platformCtx, async (tx) =>
      tx
        .insert(solicitudesRecuperacion)
        .values([
          {
            colegioId,
            identificador: `cerrada@${codigo}`,
            estado: 'CANCELADA',
            creadaEn: haceOchoDias,
          },
          {
            colegioId,
            usuarioId: staffId,
            identificador: `pendiente-vieja@${codigo}`,
            estado: 'PENDIENTE',
            creadaEn: haceOchoDias,
          },
        ])
        .returning({ id: solicitudesRecuperacion.id }),
    );
    const cerradaId = insertadas[0]?.id;
    const pendienteId = insertadas[1]?.id;
    expect(cerradaId).toBeTruthy();
    expect(pendienteId).toBeTruthy();

    const borradas = await app.get(RecuperacionService).limpiarHistorial();
    expect(borradas).toBeGreaterThanOrEqual(1);

    const restantes = await withTenant(db, platformCtx, async (tx) =>
      tx
        .select({ id: solicitudesRecuperacion.id })
        .from(solicitudesRecuperacion)
        .where(eq(solicitudesRecuperacion.id, pendienteId as string)),
    );
    expect(restantes).toHaveLength(1);

    const eliminadas = await withTenant(db, platformCtx, async (tx) =>
      tx
        .select({ id: solicitudesRecuperacion.id })
        .from(solicitudesRecuperacion)
        .where(eq(solicitudesRecuperacion.id, cerradaId as string)),
    );
    expect(eliminadas).toHaveLength(0);
  });
});
