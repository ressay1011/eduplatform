/** AsistenciaModule — lista diaria por grupo (módulo opcional). */
import { Module } from '@nestjs/common';
import { AsistenciaController } from './asistencia.controller';
import { AsistenciaRepository } from './asistencia.repository';
import { AsistenciaService } from './asistencia.service';

@Module({
  controllers: [AsistenciaController],
  providers: [AsistenciaService, AsistenciaRepository],
  exports: [AsistenciaService, AsistenciaRepository],
})
export class AsistenciaModule {}
