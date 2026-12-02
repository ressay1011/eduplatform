/**
 * Módulo raíz de la API. Cada módulo de dominio se registra aquí.
 */
import { Module } from '@nestjs/common';
import { AuthModule } from './modules/auth/auth.module';
import { AcademicoModule } from './modules/academico/academico.module';
import { AsistenciaModule } from './modules/asistencia/asistencia.module';
import { CalificacionesModule } from './modules/calificaciones/calificaciones.module';
import { DocumentosModule } from './modules/documentos/documentos.module';
import { HealthModule } from './modules/health/health.module';
import { HorariosModule } from './modules/horarios/horarios.module';
import { MatriculasModule } from './modules/matriculas/matriculas.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { PanelModule } from './modules/panel/panel.module';
import { PersonasModule } from './modules/personas/personas.module';
import { PlataformaModule } from './modules/plataforma/plataforma.module';
import { PortalModule } from './modules/portal/portal.module';
import { RecuperacionModule } from './modules/recuperacion/recuperacion.module';
import { RolesModule } from './modules/roles/roles.module';
import { UsuariosModule } from './modules/usuarios/usuarios.module';
import { DatabaseModule } from './shared/database.module';
import { SharedModule } from './shared/shared.module';

@Module({
  imports: [
    DatabaseModule,
    SharedModule,
    AuthModule,
    AcademicoModule,
    AsistenciaModule,
    HorariosModule,
    CalificacionesModule,
    DocumentosModule,
    UsuariosModule,
    RolesModule,
    PersonasModule,
    MatriculasModule,
    OnboardingModule,
    PanelModule,
    PlataformaModule,
    PortalModule,
    RecuperacionModule,
    HealthModule,
  ],
})
export class AppModule {}
