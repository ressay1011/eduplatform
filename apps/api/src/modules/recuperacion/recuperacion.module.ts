/** RecuperacionModule — cola pública + tareas del admin. */
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  RecuperacionAdminController,
  SolicitudRecuperacionPublicaController,
} from './recuperacion.controller';
import { RecuperacionRepository } from './recuperacion.repository';
import { EnlacesRecuperacionService } from './enlaces-recuperacion.service';
import { RecuperacionService } from './recuperacion.service';

@Module({
  imports: [AuthModule],
  controllers: [SolicitudRecuperacionPublicaController, RecuperacionAdminController],
  providers: [RecuperacionService, EnlacesRecuperacionService, RecuperacionRepository],
  exports: [RecuperacionService, EnlacesRecuperacionService, RecuperacionRepository],
})
export class RecuperacionModule {}
