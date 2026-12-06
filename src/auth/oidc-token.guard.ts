import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Provider } from 'oidc-provider';
import { UsersService } from '../users/users.service';

export const REQUIRED_SCOPES_KEY = 'oidc_required_scopes';
export const RequireScopes = (...scopes: string[]) =>
  SetMetadata(REQUIRED_SCOPES_KEY, scopes);

export interface OidcAuthContext {
  accountId: string;
  clientId: string;
  scopes: string[];
  grantId?: string;
}

@Injectable()
export class OidcTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly provider: Provider,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const authHeader = req.headers?.authorization as string | undefined;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        error: 'invalid_token',
        error_description: 'Missing or malformed Bearer access token',
      });
    }

    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken) {
      throw new UnauthorizedException({
        error: 'invalid_token',
        error_description: 'Bearer access token is empty',
      });
    }

    const token = await this.provider.AccessToken.find(rawToken);
    if (!token || !token.isValid) {
      throw new UnauthorizedException({
        error: 'invalid_token',
        error_description: 'The access token is invalid or expired',
      });
    }

    if (!token.accountId) {
      throw new UnauthorizedException({
        error: 'invalid_token',
        error_description: 'Access token is not associated with a user account',
      });
    }

    const user = this.usersService.findById(token.accountId);
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException({
        error: 'invalid_token',
        error_description:
          'Associated user account is unavailable or suspended',
      });
    }

    const requiredScopes =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_SCOPES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || [];

    const grantedScopes: Set<string> = token.scopes
      ? new Set(token.scopes)
      : new Set((token.scope || '').split(' ').filter(Boolean));

    for (const required of requiredScopes) {
      if (!grantedScopes.has(required)) {
        throw new ForbiddenException({
          error: 'insufficient_scope',
          error_description: `Access token lacks required scope '${required}'`,
        });
      }
    }

    req.oidcAuth = {
      accountId: token.accountId,
      clientId: token.clientId,
      scopes: Array.from(grantedScopes),
      grantId: token.grantId,
    } as OidcAuthContext;

    return true;
  }
}
