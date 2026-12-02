/**
 * PlataformaPurgaService — purga diaria de los colegios cuya ventana de
 * retención (30 días) venció. Sin esto, una baja quedaría "pendiente" para
 * siempre y los datos se conservarían indefinidamente.
 *
 * Corre al arrancar la API y cada 24 h. Se apaga con `PLATAFORMA_PURGA=off`
 * (útil en pruebas o en una instancia de solo lectura) y nunca en `test`.
 * `unref()` deja que el proceso termine aunque el temporizador siga vivo.
 */
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PlataformaService } from './plataforma.service';

const INTERVALO_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class PlataformaPurgaService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PlataformaPurgaService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly plataforma: PlataformaService) {}

  onApplicationBootstrap(): void {
    if (process.env['NODE_ENV'] === 'test' || process.env['PLATAFORMA_PURGA'] === 'off') {
      return;
    }
    const correr = (): void => {
      void this.plataforma.purgarVencidos('programador').catch((err: unknown) => {
        this.logger.error(`La purga programada falló: ${(err as Error).message}`);
      });
    };
    correr();
    this.timer = setInterval(correr, INTERVALO_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }
}
