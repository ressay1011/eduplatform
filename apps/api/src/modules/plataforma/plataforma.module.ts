/**
 * PlataformaModule — consola mínima del SUPER_ADMIN (cross-tenant).
 * `AuditService` viene del SharedModule global.
 */
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RecuperacionModule } from '../recuperacion/recuperacion.module';
import { PlataformaController } from './plataforma.controller';
import { PlataformaPurgaService } from './plataforma-purga.service';
import { PlataformaRepository } from './plataforma.repository';
import { PlataformaService } from './plataforma.service';

@Module({
  imports: [AuthModule, RecuperacionModule],
  controllers: [PlataformaController],
  providers: [PlataformaService, PlataformaRepository, PlataformaPurgaService],
  exports: [PlataformaService],
})
export class PlataformaModule {}
