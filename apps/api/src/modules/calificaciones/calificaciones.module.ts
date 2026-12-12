/** CalificacionesModule — evaluaciones, planilla y cierre de período. */
import { Module } from '@nestjs/common';
import { CalificacionesController } from './calificaciones.controller';
import { CalificacionesRepository } from './calificaciones.repository';
import { CalificacionesService } from './calificaciones.service';

@Module({
  controllers: [CalificacionesController],
  providers: [CalificacionesService, CalificacionesRepository],
  exports: [CalificacionesService, CalificacionesRepository],
})
export class CalificacionesModule {}
