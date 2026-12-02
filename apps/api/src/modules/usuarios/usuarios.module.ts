/**
 * UsuariosModule — personal del colegio (crear cuentas, permisos, reset de
 * contraseña). Importa AuthModule por PasswordService (hash bcrypt).
 */
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RecuperacionModule } from '../recuperacion/recuperacion.module';
import { RolesModule } from '../roles/roles.module';
import { UsuariosController } from './usuarios.controller';
import { UsuariosRepository } from './usuarios.repository';
import { UsuariosService } from './usuarios.service';

@Module({
  imports: [AuthModule, RolesModule, RecuperacionModule],
  controllers: [UsuariosController],
  providers: [UsuariosService, UsuariosRepository],
  exports: [UsuariosService],
})
export class UsuariosModule {}
