import { Global, Module } from '@nestjs/common';
import { PortalAuthService } from './portal-auth.service';
import { OidcTokenGuard } from './oidc-token.guard';

@Global()
@Module({
  providers: [PortalAuthService, OidcTokenGuard],
  exports: [PortalAuthService, OidcTokenGuard],
})
export class AuthModule {}
