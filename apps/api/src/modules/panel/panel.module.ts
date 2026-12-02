/** PanelModule — inicio por rol y auditoría. */
import { Module } from '@nestjs/common';
import { PanelController } from './panel.controller';
import { PanelRepository } from './panel.repository';
import { PanelService } from './panel.service';

@Module({
  controllers: [PanelController],
  providers: [PanelService, PanelRepository],
  exports: [PanelService, PanelRepository],
})
export class PanelModule {}
