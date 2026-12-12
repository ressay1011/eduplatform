/** HorariosModule — bloques y asignación de clases por grupo/docente. */
import { Module } from '@nestjs/common';
import { AcademicoModule } from '../academico/academico.module';
import { HorariosController } from './horarios.controller';
import { HorariosRepository } from './horarios.repository';
import { HorariosService } from './horarios.service';

@Module({
  imports: [AcademicoModule],
  controllers: [HorariosController],
  providers: [HorariosService, HorariosRepository],
  exports: [HorariosService, HorariosRepository],
})
export class HorariosModule {}
