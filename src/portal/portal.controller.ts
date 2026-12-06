import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { PortalAuthService } from '../auth/portal-auth.service';
import { UsersService } from '../users/users.service';
import { CertificatesService } from '../certificates/certificates.service';
import { InstitutionsService } from '../institutions/institutions.service';
import { AuditService } from '../audit/audit.service';
import { DatabaseService } from '../database/database.service';
import { getAppConfig } from '../config/app-config';

@Controller()
export class PortalController {
  constructor(
    private readonly portalAuth: PortalAuthService,
    private readonly usersService: UsersService,
    private readonly certificatesService: CertificatesService,
    private readonly institutionsService: InstitutionsService,
    private readonly auditService: AuditService,
    private readonly dbService: DatabaseService,
  ) {}

  // ========================
  // Trainee DigiLocker Portal
  // ========================

  private requireTrainee(req: Request, res: Response) {
    const session = this.portalAuth.getSession(req, 'trainee');
    if (!session) {
      res.redirect('/locker/login');
      return null;
    }
    const user = this.usersService.findById(session.actorId);
    if (!user || user.status !== 'ACTIVE') {
      this.portalAuth.destroySession(req, res, 'trainee');
      res.redirect('/locker/login');
      return null;
    }
    return { session, user };
  }

  @Get('/locker/login')
  showTraineeLogin(@Req() req: Request, @Res() res: Response) {
    const existing = this.portalAuth.getSession(req, 'trainee');
    if (existing) {
      return res.redirect('/locker');
    }
    return res.render('locker/login', { error: null, username: '' });
  }

  @Post('/locker/login')
  handleTraineeLogin(
    @Body() body: Record<string, string>,
    @Res() res: Response,
  ) {
    const username = (body.username || '').trim();
    const password = body.password || '';
    const user = this.usersService.authenticate(username, password, 'trainee');

    if (!user) {
      this.auditService.log({
        actorType: 'trainee',
        actorId: username || 'unknown',
        action: 'LOCKER_LOGIN_FAILED',
      });
      return res.status(401).render('locker/login', {
        error: 'Invalid trainee credentials or account is suspended.',
        username,
      });
    }

    this.portalAuth.createSession(res, 'trainee', user.id, null);
    this.auditService.log({
      actorType: 'trainee',
      actorId: user.id,
      action: 'LOCKER_LOGIN_SUCCESS',
      details: { username: user.username },
    });

    return res.redirect('/locker');
  }

  @Post('/locker/logout')
  logoutTraineePost(@Req() req: Request, @Res() res: Response) {
    this.portalAuth.destroySession(req, res, 'trainee');
    return res.redirect('/locker/login');
  }

  @Get('/locker/logout')
  logoutTraineeGet(@Req() req: Request, @Res() res: Response) {
    this.portalAuth.destroySession(req, res, 'trainee');
    return res.redirect('/locker/login');
  }

  @Get('/locker')
  traineeDashboard(@Req() req: Request, @Res() res: Response) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    const issued = this.certificatesService.listIssuedDocumentsForUser(
      ctx.user.id,
      { page: 1, limit: 50 },
    );
    const uploaded = this.certificatesService.listUploadedDocumentsForUser(
      ctx.user.id,
    );
    const consents = this.usersService.listConsentsForUser(ctx.user.id);

    return res.render('locker/dashboard', {
      user: ctx.user,
      issued: issued.items,
      uploaded,
      consents,
    });
  }

  @Get('/locker/issued')
  traineeIssuedDocs(
    @Req() req: Request,
    @Res() res: Response,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    const issued = this.certificatesService.listIssuedDocumentsForUser(
      ctx.user.id,
      { search, status, page: 1, limit: 100 },
    );

    return res.render('locker/issued', {
      user: ctx.user,
      issued: issued.items,
      search: search || '',
      status: status || '',
    });
  }

  @Get('/locker/uploaded')
  traineeUploadedDocs(@Req() req: Request, @Res() res: Response) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    const uploaded = this.certificatesService.listUploadedDocumentsForUser(
      ctx.user.id,
    );

    return res.render('locker/uploaded', {
      user: ctx.user,
      uploaded,
      error: null,
      success: req.query.uploaded
        ? 'Personal document uploaded successfully.'
        : null,
    });
  }

  @Post('/locker/uploaded')
  @UseInterceptors(FileInterceptor('documentFile'))
  uploadPersonalDocument(
    @Req() req: Request,
    @Res() res: Response,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: Record<string, string>,
  ) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    try {
      if (!file) {
        throw new BadRequestException('Please select a file to upload.');
      }
      this.certificatesService.uploadPersonalDocument(
        ctx.user.id,
        body.documentType || 'PERSONAL_DOC',
        body.description || file.originalname,
        file.buffer,
        file.originalname,
        file.mimetype,
      );
      return res.redirect('/locker/uploaded?uploaded=1');
    } catch (err: any) {
      const uploaded = this.certificatesService.listUploadedDocumentsForUser(
        ctx.user.id,
      );
      return res.status(400).render('locker/uploaded', {
        user: ctx.user,
        uploaded,
        error: err.message || 'Upload failed',
        success: null,
      });
    }
  }

  @Get('/locker/documents/:id')
  traineeDocumentDetail(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    const detail = this.certificatesService.getDocumentForPortalUser(
      id,
      ctx.user.id,
    );

    return res.render('locker/document-detail', {
      user: ctx.user,
      doc: detail.document,
      issued: detail.issued,
    });
  }

  @Get('/locker/documents/:id/download')
  downloadDocument(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    const detail = this.certificatesService.getDocumentForPortalUser(
      id,
      ctx.user.id,
    );
    const buffer = this.certificatesService.readDocumentFileBuffer(
      detail.fileKey,
    );
    res.setHeader('Content-Type', detail.document.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${detail.document.originalFilename}"`,
    );
    return res.send(buffer);
  }

  @Get('/locker/documents/:id/xml')
  viewIssuedDocumentXml(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    const detail = this.certificatesService.getDocumentForPortalUser(
      id,
      ctx.user.id,
    );
    if (detail.document.category !== 'ISSUED') {
      throw new BadRequestException(
        'XML is only available for institution-issued documents.',
      );
    }

    const { xml } = this.certificatesService.generateXmlFromIssuerRecord(
      detail.document.documentUri,
    );
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    return res.send(xml);
  }

  @Get('/locker/consents')
  traineeConsents(@Req() req: Request, @Res() res: Response) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    const consents = this.usersService.listConsentsForUser(ctx.user.id);
    return res.render('locker/consents', {
      user: ctx.user,
      consents,
      success: req.query.revoked ? 'Consent record marked as revoked.' : null,
    });
  }

  @Post('/locker/consents/:id/revoke')
  revokeConsent(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireTrainee(req, res);
    if (!ctx) return;

    this.usersService.revokeConsent(id, ctx.user.id);
    this.auditService.log({
      actorType: 'trainee',
      actorId: ctx.user.id,
      action: 'USER_CONSENT_REVOKED',
      resourceType: 'mock_consent',
      resourceId: id,
    });
    return res.redirect('/locker/consents?revoked=1');
  }

  // ========================
  // Mock Admin Portal
  // ========================

  private requireMockAdmin(req: Request, res: Response) {
    const session = this.portalAuth.getSession(req, 'mock_admin');
    if (!session) {
      res.redirect('/admin/login');
      return null;
    }
    const admin = this.usersService.findById(session.actorId);
    if (!admin || admin.role !== 'admin' || admin.status !== 'ACTIVE') {
      this.portalAuth.destroySession(req, res, 'mock_admin');
      res.redirect('/admin/login');
      return null;
    }
    return { session, admin };
  }

  @Get('/admin/login')
  showAdminLogin(@Req() req: Request, @Res() res: Response) {
    const existing = this.portalAuth.getSession(req, 'mock_admin');
    if (existing) {
      return res.redirect('/admin');
    }
    return res.render('admin/login', { error: null, username: '' });
  }

  @Post('/admin/login')
  handleAdminLogin(@Body() body: Record<string, string>, @Res() res: Response) {
    const username = (body.username || '').trim();
    const password = body.password || '';
    const admin = this.usersService.authenticate(username, password, 'admin');

    if (!admin) {
      return res.status(401).render('admin/login', {
        error: 'Invalid Mock Admin credentials.',
        username,
      });
    }

    this.portalAuth.createSession(res, 'mock_admin', admin.id, null);
    this.auditService.log({
      actorType: 'mock_admin',
      actorId: admin.id,
      action: 'ADMIN_LOGIN_SUCCESS',
    });

    return res.redirect('/admin');
  }

  @Post('/admin/logout')
  logoutAdminPost(@Req() req: Request, @Res() res: Response) {
    this.portalAuth.destroySession(req, res, 'mock_admin');
    return res.redirect('/admin/login');
  }

  @Get('/admin/logout')
  logoutAdminGet(@Req() req: Request, @Res() res: Response) {
    this.portalAuth.destroySession(req, res, 'mock_admin');
    return res.redirect('/admin/login');
  }

  @Get('/admin')
  adminDashboard(@Req() req: Request, @Res() res: Response) {
    const ctx = this.requireMockAdmin(req, res);
    if (!ctx) return;

    const institutions = this.institutionsService.listInstitutions();
    const issuerAdmins = this.institutionsService.listIssuerAdmins();
    const users = this.usersService.listAllUsers();
    const auditLogs = this.auditService.listRecent(40);
    const dbClients = this.dbService.db
      .prepare(
        'SELECT client_id, client_name, description, token_endpoint_auth_method, redirect_uris_json, allowed_scopes_json, created_at FROM oidc_clients ORDER BY created_at DESC',
      )
      .all()
      .map((c) => ({
        clientId: c.client_id,
        clientName: c.client_name,
        description: c.description,
        authMethod: c.token_endpoint_auth_method,
        redirectUris: JSON.parse(c.redirect_uris_json as string),
        allowedScopes: JSON.parse(c.allowed_scopes_json as string),
      }));

    const config = getAppConfig();

    return res.render('admin/dashboard', {
      admin: ctx.admin,
      institutions,
      issuerAdmins,
      users,
      auditLogs,
      dbClients,
      envRequesterClient: config.requesterClient,
      message: (req.query.msg as string) || null,
      error: (req.query.err as string) || null,
    });
  }

  @Post('/admin/institutions')
  adminCreateInstitution(
    @Body() body: Record<string, string>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireMockAdmin(req, res);
    if (!ctx) return;

    try {
      const created = this.institutionsService.createInstitutionWithAdmin({
        issuerId: body.issuerId,
        orgId: body.orgId || undefined,
        name: body.name,
        institutionType: body.institutionType || 'Training Institute',
        address: body.address || 'Simulated Campus',
        contactEmail: body.contactEmail || 'info@demo.invalid',
        contactPhone: body.contactPhone,
        adminUsername: body.adminUsername,
        adminPassword: body.adminPassword,
        adminName: body.adminName,
        adminEmail: body.adminEmail,
      });
      this.auditService.log({
        actorType: 'mock_admin',
        actorId: ctx.admin.id,
        action: 'ADMIN_CREATED_INSTITUTION',
        resourceType: 'institution',
        resourceId: created.institution.issuerId,
      });
      return res.redirect('/admin?msg=Institution+created');
    } catch (err: any) {
      return res.redirect(
        `/admin?err=${encodeURIComponent(
          err.message || 'Failed to create institution',
        )}`,
      );
    }
  }

  @Post('/admin/users')
  adminCreateUser(
    @Body() body: Record<string, string>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireMockAdmin(req, res);
    if (!ctx) return;

    try {
      const user = this.usersService.createUser({
        username: body.username,
        password: body.password,
        role: 'trainee',
        name: body.name,
        email: body.email,
        phone: body.phone,
        dob: body.dob,
        gender: (body.gender as 'M' | 'F' | 'T') || 'M',
      });
      this.auditService.log({
        actorType: 'mock_admin',
        actorId: ctx.admin.id,
        action: 'ADMIN_CREATED_USER',
        resourceType: 'user',
        resourceId: user.id,
      });
      return res.redirect('/admin?msg=Trainee+account+created');
    } catch (err: any) {
      return res.redirect(
        `/admin?err=${encodeURIComponent(
          err.message || 'Failed to create user',
        )}`,
      );
    }
  }

  @Post('/admin/users/:id/status')
  adminToggleUserStatus(
    @Param('id') id: string,
    @Body() body: Record<string, string>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireMockAdmin(req, res);
    if (!ctx) return;

    const status = body.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    this.usersService.updateStatus(id, status);
    this.auditService.log({
      actorType: 'mock_admin',
      actorId: ctx.admin.id,
      action: 'ADMIN_UPDATED_USER_STATUS',
      resourceType: 'user',
      resourceId: id,
      details: { status },
    });
    return res.redirect('/admin?msg=User+status+updated');
  }

  @Post('/admin/clients')
  adminRegisterClient(
    @Body() body: Record<string, string>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireMockAdmin(req, res);
    if (!ctx) return;

    const clientId = (body.clientId || '').trim();
    const clientName = (body.clientName || '').trim();
    if (!clientId || !clientName) {
      return res.redirect('/admin?err=Client+ID+and+Name+are+required');
    }

    const redirectUris = (body.redirectUris || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (redirectUris.length === 0) {
      return res.redirect('/admin?err=At+least+one+redirect+URI+is+required');
    }

    const allowedScopes = (
      body.allowedScopes || 'openid profile email documents:issued:read'
    )
      .split(/[\s,]+/)
      .filter(Boolean);
    const authMethod =
      body.tokenEndpointAuthMethod === 'client_secret_post' ||
      body.tokenEndpointAuthMethod === 'client_secret_basic'
        ? body.tokenEndpointAuthMethod
        : 'none';
    const now = new Date().toISOString();

    this.dbService.db
      .prepare(
        `INSERT INTO oidc_clients (
           client_id, client_name, description, client_secret,
           token_endpoint_auth_method, redirect_uris_json, allowed_scopes_json,
           require_pkce, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(client_id) DO UPDATE SET
           client_name = excluded.client_name,
           description = excluded.description,
           client_secret = COALESCE(NULLIF(excluded.client_secret, ''), oidc_clients.client_secret),
           token_endpoint_auth_method = excluded.token_endpoint_auth_method,
           redirect_uris_json = excluded.redirect_uris_json,
           allowed_scopes_json = excluded.allowed_scopes_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        clientId,
        clientName,
        body.description || '',
        body.clientSecret || null,
        authMethod,
        JSON.stringify(redirectUris),
        JSON.stringify(allowedScopes),
        now,
        now,
      );

    this.auditService.log({
      actorType: 'mock_admin',
      actorId: ctx.admin.id,
      action: 'ADMIN_REGISTERED_OIDC_CLIENT',
      resourceType: 'oidc_client',
      resourceId: clientId,
    });

    return res.redirect('/admin?msg=OIDC+client+saved');
  }

  // OIDC demo callback page (for local testing from home page)
  @Get('/callback')
  oidcDemoCallback(
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ) {
    return res.render('callback', {
      code: query.code || null,
      state: query.state || null,
      error: query.error || null,
      errorDescription: query.error_description || null,
    });
  }
}
