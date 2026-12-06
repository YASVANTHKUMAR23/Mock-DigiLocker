import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  Post,
  Res,
} from '@nestjs/common';
import { Provider } from 'oidc-provider';
import { Oidc, InteractionHelper } from 'nest-oidc-provider';
import { Response } from 'express';
import { UsersService } from '../users/users.service';
import { AuditService } from '../audit/audit.service';
import { DatabaseService } from '../database/database.service';
import { getAppConfig } from '../config/app-config';

@Controller('/interaction')
export class InteractionController {
  private readonly logger = new Logger(InteractionController.name);

  constructor(
    private readonly provider: Provider,
    private readonly usersService: UsersService,
    private readonly auditService: AuditService,
    private readonly dbService: DatabaseService,
  ) {}

  private getClientDescription(clientId: string): string {
    const dbClient = this.dbService.db
      .prepare('SELECT description FROM oidc_clients WHERE client_id = ?')
      .get(clientId);
    if (dbClient?.description) {
      return dbClient.description as string;
    }
    const config = getAppConfig();
    if (clientId === config.requesterClient.clientId) {
      return config.requesterClient.description;
    }
    return 'This requester application is requesting permission to verify your identity and access your institution-issued digital certificates.';
  }

  @Get(':uid')
  async login(
    @Oidc.Interaction() interaction: InteractionHelper,
    @Res() res: Response,
  ) {
    const { prompt, params, uid } = await interaction.details();
    const clientId = params.client_id as string;
    const client = await this.provider.Client.find(clientId);

    res.render(prompt.name, {
      details: prompt.details,
      client,
      clientDescription: this.getClientDescription(clientId),
      params,
      uid,
      error: null,
      username: '',
    });
  }

  @Post(':uid')
  async loginCheck(
    @Oidc.Interaction() interaction: InteractionHelper,
    @Body() form: Record<string, string>,
    @Res() res: Response,
  ) {
    const { prompt, params, uid } = await interaction.details();
    const clientId = params.client_id as string;
    const client = await this.provider.Client.find(clientId);

    if (prompt.name !== 'login') {
      throw new BadRequestException('invalid prompt name');
    }

    const username = (form.user || '').trim();
    const password = form.password || '';

    if (!username || !password) {
      return res.status(400).render('login', {
        details: prompt.details,
        client,
        clientDescription: this.getClientDescription(clientId),
        params,
        uid,
        error: 'Username and password are required.',
        username,
      });
    }

    const user = this.usersService.authenticate(username, password, 'trainee');
    if (!user) {
      this.logger.warn(`Failed OIDC login attempt for username: ${username}`);
      this.auditService.log({
        actorType: 'trainee',
        actorId: username,
        action: 'OIDC_LOGIN_FAILED',
        resourceType: 'oidc_client',
        resourceId: clientId,
      });

      return res.status(401).render('login', {
        details: prompt.details,
        client,
        clientDescription: this.getClientDescription(clientId),
        params,
        uid,
        error: 'Invalid username or password, or account is suspended.',
        username,
      });
    }

    this.logger.debug(
      `OIDC login succeeded for ${user.username} (UID: ${uid})`,
    );
    this.auditService.log({
      actorType: 'trainee',
      actorId: user.id,
      action: 'OIDC_LOGIN_SUCCESS',
      resourceType: 'oidc_client',
      resourceId: clientId,
      details: { username: user.username },
    });

    await interaction.finished(
      {
        login: {
          accountId: user.id,
        },
      },
      { mergeWithLastSubmission: false },
    );
  }

  @Post(':uid/confirm')
  async confirmLogin(@Oidc.Interaction() interaction: InteractionHelper) {
    const interactionDetails = await interaction.details();
    const { prompt, params, session } = interactionDetails;
    let { grantId } = interactionDetails;

    if (!session?.accountId) {
      throw new BadRequestException('No authenticated session for consent');
    }

    const clientId = params.client_id as string;
    const grant = grantId
      ? await this.provider.Grant.find(grantId)
      : new this.provider.Grant({
          accountId: session.accountId,
          clientId,
        });

    const grantedScopeList: string[] = [];

    if (prompt.details.missingOIDCScope) {
      const scopes = prompt.details.missingOIDCScope as string[];
      grant.addOIDCScope(scopes.join(' '));
      grantedScopeList.push(...scopes);
    }

    if (prompt.details.missingOIDCClaims) {
      grant.addOIDCClaims(prompt.details.missingOIDCClaims as string[]);
    }

    if (prompt.details.missingResourceScopes) {
      for (const [indicator, scopes] of Object.entries(
        prompt.details.missingResourceScopes,
      )) {
        const list = scopes as string[];
        grant.addResourceScope(indicator, list.join(' '));
        grantedScopeList.push(...list);
      }
    }

    grantId = await grant.save();

    const effectiveScopes =
      grantedScopeList.length > 0
        ? grantedScopeList.join(' ')
        : (params.scope as string) || 'openid';

    this.usersService.recordConsent(
      session.accountId,
      clientId,
      effectiveScopes,
      'GRANTED',
    );
    this.auditService.log({
      actorType: 'trainee',
      actorId: session.accountId,
      action: 'OIDC_CONSENT_GRANTED',
      resourceType: 'oidc_client',
      resourceId: clientId,
      details: { scopes: effectiveScopes },
    });

    await interaction.finished(
      {
        consent: {
          grantId,
        },
      },
      { mergeWithLastSubmission: true },
    );
  }

  @Get(':uid/abort')
  async abortLoginGet(@Oidc.Interaction() interaction: InteractionHelper) {
    return this.handleAbort(interaction);
  }

  @Post(':uid/abort')
  async abortLoginPost(@Oidc.Interaction() interaction: InteractionHelper) {
    return this.handleAbort(interaction);
  }

  private async handleAbort(interaction: InteractionHelper) {
    const details = await interaction.details();
    const clientId = details.params.client_id as string;
    const accountId = details.session?.accountId;

    if (accountId) {
      this.usersService.recordConsent(
        accountId,
        clientId,
        (details.params.scope as string) || '',
        'DENIED',
      );
      this.auditService.log({
        actorType: 'trainee',
        actorId: accountId,
        action: 'OIDC_CONSENT_DENIED',
        resourceType: 'oidc_client',
        resourceId: clientId,
      });
    }

    await interaction.finished(
      {
        error: 'access_denied',
        error_description: 'End-user aborted interaction',
      },
      { mergeWithLastSubmission: false },
    );
  }
}
