import {
  OidcConfiguration,
  OidcModuleOptions,
  OidcModuleOptionsFactory,
} from 'nest-oidc-provider';
import { Injectable } from '@nestjs/common';
import { AdapterFactory } from 'oidc-provider';
import { TestAdapter } from '../adapters/test.adapter';
import { DatabaseService } from '../database/database.service';
import { UsersService } from '../users/users.service';
import { getAppConfig } from './app-config';

@Injectable()
export class OidcConfigService implements OidcModuleOptionsFactory {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly usersService: UsersService,
  ) {}

  createModuleOptions(): OidcModuleOptions | Promise<OidcModuleOptions> {
    const config = getAppConfig();
    return {
      issuer: config.issuerUrl,
      path: '/oidc',
      oidc: this.getConfiguration(),
    };
  }

  createAdapterFactory(): AdapterFactory | Promise<AdapterFactory> {
    return (modelName: string) => new TestAdapter(modelName, this.dbService);
  }

  getConfiguration(): OidcConfiguration {
    const config = getAppConfig();
    const { requesterClient } = config;

    const clients: Record<string, any>[] = [];

    const capacityConnectClient: Record<string, any> = {
      client_id: requesterClient.clientId,
      client_name: requesterClient.clientName,
      response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: requesterClient.tokenEndpointAuthMethod,
      application_type: 'web',
      redirect_uris: requesterClient.redirectUris,
      scope: requesterClient.allowedScopes.join(' '),
    };

    if (
      requesterClient.clientSecret &&
      requesterClient.tokenEndpointAuthMethod !== 'none'
    ) {
      capacityConnectClient.client_secret = requesterClient.clientSecret;
    }

    clients.push(capacityConnectClient);

    if (config.enableDemoClient && requesterClient.clientId !== 'test') {
      clients.push({
        client_id: 'test',
        client_name: 'Mock DigiLocker Demo Client',
        response_types: ['code'],
        grant_types: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_method: 'none',
        application_type: 'web',
        redirect_uris: [`${config.issuerUrl}/callback`],
        scope: 'openid offline_access profile email documents:issued:read',
      });
    }

    return {
      clients,
      pkce: {
        methods: ['S256'],
        required: () => true,
      },
      scopes: [
        'openid',
        'offline_access',
        'profile',
        'email',
        'phone',
        'address',
        'documents:issued:read',
      ],
      claims: {
        openid: ['sub'],
        profile: ['name', 'given_name', 'birthdate', 'gender'],
        email: ['email'],
        phone: ['phone_number'],
        address: ['address'],
        'documents:issued:read': [],
      },
      conformIdTokenClaims: false,
      findAccount: async (_ctx: any, sub: string) => {
        return this.usersService.findOidcAccount(sub);
      },
      features: {
        devInteractions: {
          enabled: false,
        },
        revocation: {
          enabled: true,
        },
        introspection: {
          enabled: true,
        },
      },
      interactions: {
        url(_, interaction) {
          return `/interaction/${interaction.uid}`;
        },
      },
      cookies: {
        keys: config.cookieKeys,
      },
      ttl: {
        AccessToken: 3600,
        AuthorizationCode: 600,
        IdToken: 3600,
        RefreshToken: 14 * 24 * 60 * 60,
        Interaction: 3600,
        Session: 14 * 24 * 60 * 60,
        Grant: 14 * 24 * 60 * 60,
      },
      jwks: config.jwks as any,
    };
  }
}
