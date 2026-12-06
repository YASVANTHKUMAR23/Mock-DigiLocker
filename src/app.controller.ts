import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { Request, Response } from 'express';
import { OidcService } from 'nest-oidc-provider';
import { getAppConfig } from './config/app-config';
import { InstitutionsService } from './institutions/institutions.service';
import { UsersService } from './users/users.service';

@Controller()
export class AppController {
  constructor(
    private readonly oidcService: OidcService,
    private readonly institutionsService: InstitutionsService,
    private readonly usersService: UsersService,
  ) {}

  @Get('/')
  async home(
    @Req() req: Request,
    @Res() res: Response,
    @Query() query: Record<string, string>,
  ) {
    const config = getAppConfig();
    let accountId: string | null = null;
    let accountName: string | null = null;
    const scopes: string | null = query.scopes || null;

    try {
      const session = await this.oidcService.getSession(req, res);
      if (session?.accountId) {
        accountId = session.accountId;
        const user = this.usersService.findById(session.accountId);
        accountName = user?.name || session.accountId;
      }
    } catch {
      // Ignore missing/invalid OIDC session cookie
    }

    const origin = `${req.protocol}://${
      req.get('host') || `localhost:${config.port}`
    }`;
    const institutions = this.institutionsService.listInstitutions();

    return res.render('index', {
      origin,
      query,
      accountId,
      accountName,
      scopes,
      institutions,
      requesterClientId: config.requesterClient.clientId,
      requesterClientName: config.requesterClient.clientName,
    });
  }

  @Get('/health')
  health() {
    return {
      status: 'ok',
      service: 'mock-digilocker',
      timestamp: new Date().toISOString(),
    };
  }
}
