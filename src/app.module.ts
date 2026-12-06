import { Module } from '@nestjs/common';
import { OidcModule } from 'nest-oidc-provider';
import { OidcConfigModule } from './config/oidc-config.module';
import { OidcConfigService } from './config/oidc-config.service';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { InteractionModule } from './interaction/interaction.module';
import { DatabaseModule } from './database/database.module';
import { AuditModule } from './audit/audit.module';
import { UsersModule } from './users/users.module';
import { StorageModule } from './storage/storage.module';
import { AuthModule } from './auth/auth.module';
import { CertificatesModule } from './certificates/certificates.module';
import { InstitutionsModule } from './institutions/institutions.module';
import { DocumentsModule } from './documents/documents.module';
import { PortalModule } from './portal/portal.module';
import { SeedModule } from './seed/seed.module';

@Module({
  imports: [
    DatabaseModule,
    AuditModule,
    UsersModule,
    StorageModule,
    OidcModule.forRootAsync({
      imports: [OidcConfigModule],
      useExisting: OidcConfigService,
    }),
    AuthModule,
    CertificatesModule,
    InstitutionsModule,
    InteractionModule,
    DocumentsModule,
    PortalModule,
    SeedModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
