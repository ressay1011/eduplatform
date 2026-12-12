/**
 * Aviso de baja programada de /plataforma.
 *
 * El aviso se descarta al pulsar «Revisar» y no debe volver en la misma
 * sesión del navegador. Se guarda en sessionStorage (no localStorage) y el
 * login de plataforma lo reinicia para que vuelva a mostrarse la próxima vez
 * que se inicia sesión.
 */
const CLAVE = 'eduplatform:plataforma:banner-baja-revisado';

function almacen(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function bannerBajaRevisado(): boolean {
  return almacen()?.getItem(CLAVE) === '1';
}

export function marcarBannerBajaRevisado(): void {
  almacen()?.setItem(CLAVE, '1');
}

export function reiniciarBannerBaja(): void {
  almacen()?.removeItem(CLAVE);
}
