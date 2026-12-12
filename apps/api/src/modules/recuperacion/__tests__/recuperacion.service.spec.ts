/** Recuperación: respuesta pública genérica y enlaces mágicos de un solo uso. */
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../../../shared/audit.service';
import type { PasswordService } from '../../auth/password.service';
import type { EnlacesRecuperacionService } from '../enlaces-recuperacion.service';
import { RecuperacionService, type ActorRecuperacion } from '../recuperacion.service';
import type { RecuperacionRepository } from '../recuperacion.repository';

const ACTOR: ActorRecuperacion = {
  colegioId: 'c1',
  usuarioId: 'admin-1',
  esAdmin: true,
};

const ENLACE = {
  enlace: 'http://localhost:3000/recuperar-password?token=t',
  enviado: true,
  emailContacto: 'ana@colegio.edu.co',
};

function servicio(parcial: Partial<RecuperacionRepository> = {}) {
  const repo = {
    findColegioPorCodigo: vi.fn(async () => ({ id: 'c1', estado: 'ACTIVO' })),
    encolar: vi.fn(async () => 's1'),
    limpiarAntiguas: vi.fn(async () => 0),
    reclamarRecibidas: vi.fn(async () => []),
    liberarReclamosVencidos: vi.fn(async () => 0),
    buscarUsuario: vi.fn(async () => null),
    marcarPendiente: vi.fn(async () => undefined),
    marcarEnviada: vi.fn(async () => undefined),
    marcarDescartada: vi.fn(async () => undefined),
    listarPendientes: vi.fn(async () => []),
    findPendiente: vi.fn(async () => null),
    atender: vi.fn(async () => undefined),
    cancelar: vi.fn(async () => true),
    contarPendientes: vi.fn(async () => 0),
    ...parcial,
  };
  const enlaces = {
    crear: vi.fn(async () => ENLACE),
    canjear: vi.fn(async () => ({ colegioId: 'c1', usuarioId: 'u1', solicitudId: 's1' })),
    esVigente: vi.fn(async () => true),
  };
  const passwords = { hash: vi.fn(async () => 'hash'), verify: vi.fn(async () => true) };
  const audit = { registrar: vi.fn(async () => undefined) };
  const service = new RecuperacionService(
    repo as unknown as RecuperacionRepository,
    enlaces as unknown as EnlacesRecuperacionService,
    passwords as unknown as PasswordService,
    audit as unknown as AuditService,
  );
  return { service, repo, enlaces, passwords, audit };
}

describe('RecuperacionService', () => {
  it('responde antes de mirar si el usuario existe', async () => {
    const { service, repo } = servicio();

    const resultado = await service.crear({ usuario: 'ana@colegio' });

    expect(resultado).toEqual({ recibida: true });
    expect(repo.findColegioPorCodigo).toHaveBeenCalledWith('colegio');
    expect(repo.encolar).toHaveBeenCalledWith('c1', 'ana@colegio', expect.any(Date));
    expect(repo.buscarUsuario).not.toHaveBeenCalled();
  });

  it('purga solicitudes cerradas con una retención de siete días', async () => {
    const { service, repo } = servicio({ limpiarAntiguas: vi.fn(async () => 3) });

    await expect(service.limpiarHistorial()).resolves.toBe(3);

    const antes = vi.mocked(repo.limpiarAntiguas).mock.calls[0]?.[0];
    expect(antes).toBeInstanceOf(Date);
    const retencionMs = Date.now() - (antes as Date).getTime();
    expect(retencionMs).toBeGreaterThanOrEqual(7 * 24 * 60 * 60_000);
  });

  it('un colegio inexistente también recibe la respuesta genérica', async () => {
    const { service, repo } = servicio({ findColegioPorCodigo: vi.fn(async () => null) });

    await expect(service.crear({ usuario: 'ana@no-existe' })).resolves.toEqual({
      recibida: true,
    });
    expect(repo.encolar).not.toHaveBeenCalled();
    expect(repo.buscarUsuario).not.toHaveBeenCalled();
  });

  it('deja pendiente una cuenta sin correo, para atención manual', async () => {
    const { service, repo, enlaces } = servicio({
      reclamarRecibidas: vi.fn(async () => [
        { id: 's1', colegioId: 'c1', identificador: 'ana@colegio' },
      ]),
      buscarUsuario: vi.fn(async () => ({
        id: 'u1',
        usuario: 'ana@colegio',
        nombres: 'Ana',
        apellidos: 'Pérez',
        esAdmin: false,
        emailContacto: null,
      })),
    });

    await service.procesarRecibidas();

    expect(repo.buscarUsuario).toHaveBeenCalledWith('c1', 'ana@colegio');
    expect(repo.marcarPendiente).toHaveBeenCalledWith('s1', 'c1', 'u1', 'COLEGIO');
    expect(enlaces.crear).not.toHaveBeenCalled();
    expect(repo.marcarDescartada).not.toHaveBeenCalled();
  });

  it('envía el enlace por correo y deja la solicitud en ENVIADA', async () => {
    const { service, repo, enlaces } = servicio({
      reclamarRecibidas: vi.fn(async () => [
        { id: 's1', colegioId: 'c1', identificador: 'ana@colegio' },
      ]),
      buscarUsuario: vi.fn(async () => ({
        id: 'u1',
        usuario: 'ana@colegio',
        nombres: 'Ana',
        apellidos: 'Pérez',
        esAdmin: false,
        emailContacto: 'ana@colegio.edu.co',
      })),
    });

    await service.procesarRecibidas();

    expect(enlaces.crear).toHaveBeenCalledWith({
      colegioId: 'c1',
      usuarioId: 'u1',
      usuario: 'ana@colegio',
      emailContacto: 'ana@colegio.edu.co',
      solicitudId: 's1',
    });
    expect(repo.marcarEnviada).toHaveBeenCalledWith('s1', 'c1', 'u1', 'COLEGIO');
    expect(repo.marcarPendiente).not.toHaveBeenCalled();
  });

  it('descarta la solicitud cuando el usuario no existe, sin borrar la respuesta pública', async () => {
    const { service, repo } = servicio({
      reclamarRecibidas: vi.fn(async () => [
        { id: 's1', colegioId: 'c1', identificador: 'nadie@colegio' },
      ]),
    });

    await service.procesarRecibidas();

    expect(repo.marcarDescartada).toHaveBeenCalledWith('s1', 'c1');
    expect(repo.marcarPendiente).not.toHaveBeenCalled();
  });

  it('solo un admin puede listar las solicitudes', async () => {
    const { service, repo } = servicio();

    await expect(service.listar({ ...ACTOR, esAdmin: false })).rejects.toMatchObject({
      status: 403,
    });
    expect(repo.listarPendientes).not.toHaveBeenCalled();
  });

  it('restablecer genera un enlace y marca la solicitud como enviada', async () => {
    const { service, repo, enlaces } = servicio({
      findPendiente: vi.fn(async () => ({
        id: 's1',
        usuarioId: 'u1',
        usuario: 'ana@colegio',
        emailContacto: 'ana@colegio.edu.co',
      })),
    });

    const resultado = await service.restablecer(ACTOR, 's1');

    expect(resultado).toEqual(ENLACE);
    expect(enlaces.crear).toHaveBeenCalledWith({
      colegioId: 'c1',
      usuarioId: 'u1',
      usuario: 'ana@colegio',
      emailContacto: 'ana@colegio.edu.co',
      solicitudId: 's1',
      revocarSesiones: true,
      invalidarPassword: true,
    });
    expect(repo.marcarEnviada).toHaveBeenCalledWith('s1', 'c1', 'u1', 'COLEGIO');
  });

  it('canjea el token y cambia la contraseña sin exponerla', async () => {
    const { service, enlaces, passwords } = servicio();

    await expect(
      service.restablecerConToken({ token: 'token-de-prueba', passwordNueva: 'Segura123' }),
    ).resolves.toEqual({ actualizada: true });
    expect(passwords.hash).toHaveBeenCalledWith('Segura123');
    expect(enlaces.canjear).toHaveBeenCalledWith('token-de-prueba', 'hash');
  });

  it('no calcula bcrypt si el token no está vigente', async () => {
    const { service, enlaces, passwords } = servicio();
    enlaces.esVigente.mockResolvedValueOnce(false);

    await expect(
      service.restablecerConToken({ token: 'token-inventado', passwordNueva: 'Segura123' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(enlaces.canjear).not.toHaveBeenCalled();
  });

  it('no restablece si el actor no es admin', async () => {
    const { service, repo, enlaces } = servicio();

    await expect(service.restablecer({ ...ACTOR, esAdmin: false }, 's1')).rejects.toMatchObject({
      status: 403,
    });
    expect(repo.findPendiente).not.toHaveBeenCalled();
    expect(enlaces.crear).not.toHaveBeenCalled();
  });
});
