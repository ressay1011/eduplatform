/** AcadémicoModule — estructura y catálogos del año lectivo. */
import { Module } from '@nestjs/common';
import { AcademicoController } from './academico.controller';
import { AcademicoRepository } from './academico.repository';
import { AcademicoService } from './academico.service';

@Module({
  controllers: [AcademicoController],
  providers: [AcademicoService, AcademicoRepository],
  exports: [AcademicoService, AcademicoRepository],
})
export class AcademicoModule {}
