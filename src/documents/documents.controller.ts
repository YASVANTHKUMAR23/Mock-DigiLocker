import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  OidcAuthContext,
  OidcTokenGuard,
  RequireScopes,
} from '../auth/oidc-token.guard';
import { CertificatesService } from '../certificates/certificates.service';
import { UsersService } from '../users/users.service';
import { AuditService } from '../audit/audit.service';
import { InstitutionsService } from '../institutions/institutions.service';

interface AuthedRequest extends Request {
  oidcAuth: OidcAuthContext;
}

@Controller()
export class DocumentsController {
  constructor(
    private readonly certificatesService: CertificatesService,
    private readonly usersService: UsersService,
    private readonly auditService: AuditService,
    private readonly institutionsService: InstitutionsService,
  ) {}

  @Get('/oauth2/1/user')
  @UseGuards(OidcTokenGuard)
  @RequireScopes('openid')
  getOAuthUser(@Req() req: AuthedRequest) {
    const { accountId, scopes } = req.oidcAuth;
    const user = this.usersService.findById(accountId);
    if (!user) {
      throw new NotFoundException({
        error: 'user_not_found',
        error_description: 'User account not found',
      });
    }
    const scopeSet = new Set(scopes);
    const response: Record<string, any> = {
      digilockerid: user.id,
      eaadhaar: 'N',
    };
    if (scopeSet.has('profile')) {
      response.name = user.name;
      response.dob = (user.dob || '').replace(/-/g, '');
      response.gender = user.gender || 'M';
    }
    if (scopeSet.has('email')) {
      response.email = user.email;
    }
    return response;
  }

  @Get('/oauth2/2/files/issued')
  @UseGuards(OidcTokenGuard)
  @RequireScopes('documents:issued:read')
  listIssuedV2(
    @Req() req: AuthedRequest,
    @Query('issuerId') issuerId?: string,
    @Query('issuerid') issueridAlt?: string,
    @Query('doctype') doctype?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('q') qAlt?: string,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const { accountId, clientId } = req.oidcAuth;
    const result = this.certificatesService.listIssuedDocumentsForUser(
      accountId,
      {
        issuerId: issuerId || issueridAlt,
        doctype,
        status,
        search: search || qAlt,
        fromDate,
        toDate,
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20,
      },
    );

    this.auditService.log({
      actorType: 'oidc_client',
      actorId: clientId,
      action: 'REQUESTER_LIST_ISSUED_DOCUMENTS',
      resourceType: 'user',
      resourceId: accountId,
      details: { count: result.items.length, page: result.page },
    });

    return {
      items: result.items.map((item) => ({
        name: item.qualification,
        type: 'file',
        size: String(item.fileSize),
        date: item.issueDate.includes('T')
          ? item.issueDate
          : `${item.issueDate}T00:00:00Z`,
        parent: '',
        mime: item.hasIssuerRecord
          ? ['application/pdf', 'application/xml']
          : ['application/pdf'],
        uri: item.documentUri,
        doctype: item.certificateType,
        description: `${item.qualification} - ${item.course}`,
        issuerid: item.issuerId,
        issuer: item.institutionName,
        certificateId: item.certificateId,
        status: item.status,
      })),
      resource: 'issued',
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      },
    };
  }

  @Get('/oauth2/1/files/issued')
  @UseGuards(OidcTokenGuard)
  @RequireScopes('documents:issued:read')
  listIssuedV1(
    @Req() req: AuthedRequest,
    @Query('issuerId') issuerId?: string,
    @Query('doctype') doctype?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.listIssuedV2(
      req,
      issuerId,
      undefined,
      doctype,
      status,
      search,
      undefined,
      undefined,
      undefined,
      page,
      limit,
    );
  }

  @Get('/oauth2/1/file/:uri')
  @UseGuards(OidcTokenGuard)
  @RequireScopes('documents:issued:read')
  getFileByUri(
    @Param('uri') uri: string,
    @Req() req: AuthedRequest,
    @Res() res: Response,
  ) {
    if (!uri || !uri.trim()) {
      throw new BadRequestException({
        error: 'uri_missing',
        error_description: 'URI parameter missing',
      });
    }

    const decodedUri = decodeURIComponent(uri.trim());
    const { accountId, clientId } = req.oidcAuth;
    const fileResult =
      this.certificatesService.getIssuedPdfForAuthorizedRequester(
        decodedUri,
        accountId,
      );

    this.auditService.log({
      actorType: 'oidc_client',
      actorId: clientId,
      action: 'REQUESTER_GET_FILE',
      resourceType: 'document_uri',
      resourceId: decodedUri,
      details: { accountId, status: fileResult.certificate?.status || null },
    });

    res.setHeader('Content-Type', fileResult.mimeType || 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${fileResult.filename}"`,
    );
    if (fileResult.certificate?.status) {
      res.setHeader('X-Certificate-Status', fileResult.certificate.status);
    }
    return res.send(fileResult.buffer);
  }

  @Get('/oauth2/1/xml/:uri')
  @UseGuards(OidcTokenGuard)
  @RequireScopes('documents:issued:read')
  getXmlByUri(
    @Param('uri') uri: string,
    @Req() req: AuthedRequest,
    @Res() res: Response,
  ) {
    if (!uri || !uri.trim()) {
      throw new BadRequestException({
        error: 'uri_missing',
        error_description: 'URI parameter missing',
      });
    }

    const decodedUri = decodeURIComponent(uri.trim());
    const { accountId, clientId } = req.oidcAuth;
    const xmlResult =
      this.certificatesService.getIssuedXmlForAuthorizedRequester(
        decodedUri,
        accountId,
      );

    this.auditService.log({
      actorType: 'oidc_client',
      actorId: clientId,
      action: 'REQUESTER_GET_XML',
      resourceType: 'document_uri',
      resourceId: decodedUri,
      details: {
        accountId,
        certificateId: xmlResult.certificateId,
        status: xmlResult.status,
      },
    });

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('X-Certificate-Status', xmlResult.status);
    return res.send(xmlResult.xml);
  }

  // --- Optional convenience internal APIs ---

  @Get('/api/v1/documents')
  @UseGuards(OidcTokenGuard)
  @RequireScopes('documents:issued:read')
  listDocumentsApi(
    @Req() req: AuthedRequest,
    @Query('issuerId') issuerId?: string,
    @Query('doctype') doctype?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const result = this.certificatesService.listIssuedDocumentsForUser(
      req.oidcAuth.accountId,
      {
        issuerId,
        doctype,
        status,
        search,
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20,
      },
    );
    return result;
  }

  @Get('/api/v1/documents/:id')
  @UseGuards(OidcTokenGuard)
  @RequireScopes('documents:issued:read')
  getDocumentApi(@Param('id') id: string, @Req() req: AuthedRequest) {
    const cert = this.certificatesService.getCertificateById(id);
    if (!cert) {
      throw new NotFoundException({
        error: 'record_not_found',
        error_description: 'Document not found',
      });
    }
    if (cert.traineeId !== req.oidcAuth.accountId) {
      throw new NotFoundException({
        error: 'record_not_found',
        error_description: 'Document not found for authenticated user',
      });
    }
    return cert;
  }

  @Get('/api/v1/issuers/:id')
  getIssuerApi(@Param('id') id: string) {
    const inst = this.institutionsService.findByAnyId(id);
    return {
      id: inst.id,
      issuerId: inst.issuerId,
      orgId: inst.orgId,
      name: inst.name,
      institutionType: inst.institutionType,
      address: inst.address,
      contactEmail: inst.contactEmail,
      contactPhone: inst.contactPhone,
      status: inst.status,
      isSimulated: inst.isSimulated,
    };
  }
}
