import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { XMLParser } from 'fast-xml-parser';
import { PortalAuthService } from '../auth/portal-auth.service';
import {
  CertificatesService,
  CertificateStatus,
} from '../certificates/certificates.service';
import { UsersService } from '../users/users.service';
import { AuditService } from '../audit/audit.service';
import { InstitutionsService } from './institutions.service';

@Controller()
export class InstitutionsController {
  private readonly xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });

  constructor(
    private readonly institutionsService: InstitutionsService,
    private readonly certificatesService: CertificatesService,
    private readonly portalAuthService: PortalAuthService,
    private readonly usersService: UsersService,
    private readonly auditService: AuditService,
  ) {}

  private requireIssuerSession(req: Request, res: Response) {
    const session = this.portalAuthService.getSession(req, 'issuer_admin');
    if (!session) {
      res.redirect('/institution/login');
      return null;
    }
    const admin = this.institutionsService.findAdminById(session.actorId);
    const institution = session.institutionId
      ? this.institutionsService.findById(session.institutionId)
      : null;
    if (!admin || !institution) {
      this.portalAuthService.destroySession(req, res, 'issuer_admin');
      res.redirect('/institution/login');
      return null;
    }
    return { session, admin, institution };
  }

  @Get('/institution/login')
  showLogin(@Req() req: Request, @Res() res: Response) {
    const existing = this.portalAuthService.getSession(req, 'issuer_admin');
    if (existing) {
      return res.redirect('/institution');
    }
    return res.render('institution/login', {
      error: null,
      username: '',
      institutions: this.institutionsService.listInstitutions(),
    });
  }

  @Post('/institution/login')
  handleLogin(@Body() body: Record<string, string>, @Res() res: Response) {
    const username = (body.username || '').trim();
    const password = body.password || '';
    const auth = this.institutionsService.authenticateAdmin(username, password);

    if (!auth) {
      this.auditService.log({
        actorType: 'issuer_admin',
        actorId: username || 'unknown',
        action: 'ISSUER_LOGIN_FAILED',
      });
      return res.status(401).render('institution/login', {
        error: 'Invalid issuer administrator credentials or inactive account.',
        username,
        institutions: this.institutionsService.listInstitutions(),
      });
    }

    this.portalAuthService.createSession(
      res,
      'issuer_admin',
      auth.admin.id,
      auth.institution.id,
    );
    this.auditService.log({
      actorType: 'issuer_admin',
      actorId: auth.admin.id,
      action: 'ISSUER_LOGIN_SUCCESS',
      resourceType: 'institution',
      resourceId: auth.institution.issuerId,
    });

    return res.redirect('/institution');
  }

  @Post('/institution/logout')
  handleLogoutPost(@Req() req: Request, @Res() res: Response) {
    this.portalAuthService.destroySession(req, res, 'issuer_admin');
    return res.redirect('/institution/login');
  }

  @Get('/institution/logout')
  handleLogoutGet(@Req() req: Request, @Res() res: Response) {
    this.portalAuthService.destroySession(req, res, 'issuer_admin');
    return res.redirect('/institution/login');
  }

  @Get('/institution')
  dashboard(@Req() req: Request, @Res() res: Response) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const certificates = this.certificatesService.listByInstitution(
      ctx.institution.id,
    );
    const stats = {
      total: certificates.length,
      issued: certificates.filter((c) => c.status === 'ISSUED').length,
      revoked: certificates.filter((c) => c.status === 'REVOKED').length,
      suspended: certificates.filter((c) => c.status === 'SUSPENDED').length,
    };

    return res.render('institution/dashboard', {
      admin: ctx.admin,
      institution: ctx.institution,
      certificates,
      stats,
    });
  }

  @Get('/institution/issue')
  showIssueForm(@Req() req: Request, @Res() res: Response) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const trainees = this.usersService.listTrainees();
    return res.render('institution/issue', {
      admin: ctx.admin,
      institution: ctx.institution,
      trainees,
      error: null,
      form: {},
    });
  }

  @Post('/institution/issue')
  @UseInterceptors(FileInterceptor('certificatePdf'))
  issueCertificate(
    @Req() req: Request,
    @Res() res: Response,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: Record<string, string>,
  ) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const trainees = this.usersService.listTrainees();

    try {
      if (!file) {
        throw new BadRequestException('Please upload a certificate PDF file.');
      }

      const issued = this.certificatesService.issueCertificate(
        {
          institutionId: ctx.institution.id,
          traineeId: body.traineeId,
          studentName: body.studentName,
          studentId: body.studentId,
          studentDob: body.studentDob,
          qualification: body.qualification,
          course: body.course,
          certificateType: body.certificateType || 'DEGREE',
          examinationName: body.examinationName,
          examinationMonth: body.examinationMonth,
          examinationYear: body.examinationYear,
          issueDate: body.issueDate || new Date().toISOString().slice(0, 10),
          result: body.result || 'PASS',
          marksTotal: body.marksTotal,
          marksMax: body.marksMax,
          percentage: body.percentage,
          cgpa: body.cgpa,
          cgpaMax: body.cgpaMax || '10.0',
          grade: body.grade,
          actorId: ctx.admin.id,
        },
        file.buffer,
        file.originalname,
        file.mimetype,
      );

      return res.redirect(`/institution/certificates/${issued.id}`);
    } catch (err: any) {
      return res.status(400).render('institution/issue', {
        admin: ctx.admin,
        institution: ctx.institution,
        trainees,
        error: err.message || 'Failed to issue certificate',
        form: body,
      });
    }
  }

  @Get('/institution/certificates/:id')
  certificateDetails(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const cert = this.certificatesService.getCertificateById(id);
    if (!cert || cert.institutionId !== ctx.institution.id) {
      throw new NotFoundException('Certificate not found for this institution');
    }

    const trainee = this.usersService.findById(cert.traineeId);
    return res.render('institution/certificate-detail', {
      admin: ctx.admin,
      institution: ctx.institution,
      cert,
      trainee,
      error: null,
      success: req.query.updated ? 'Certificate status updated.' : null,
    });
  }

  @Post('/institution/certificates/:id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() body: Record<string, string>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const status = (body.status || '').toUpperCase() as CertificateStatus;
    if (!['ISSUED', 'REVOKED', 'SUSPENDED'].includes(status)) {
      throw new BadRequestException('Invalid certificate status');
    }

    const updated = this.certificatesService.updateCertificateStatus(
      id,
      ctx.institution.id,
      status,
      body.reason,
      ctx.admin.id,
    );

    return res.redirect(`/institution/certificates/${updated.id}?updated=1`);
  }

  @Post('/institution/certificates/:id/revoke')
  revokeCertificate(
    @Param('id') id: string,
    @Body() body: Record<string, string>,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const updated = this.certificatesService.updateCertificateStatus(
      id,
      ctx.institution.id,
      'REVOKED',
      body.reason || 'Revoked by institution administrator',
      ctx.admin.id,
    );

    return res.redirect(`/institution/certificates/${updated.id}?updated=1`);
  }

  @Get('/institution/certificates/:id/pdf')
  downloadCertificatePdf(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const cert = this.certificatesService.getCertificateById(id);
    if (!cert || cert.institutionId !== ctx.institution.id) {
      throw new NotFoundException('Certificate not found');
    }
    const { buffer, filename, mimeType } =
      this.certificatesService.getIssuedPdfForAuthorizedRequester(
        cert.documentUri,
        cert.traineeId,
      );

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    return res.send(buffer);
  }

  @Get('/institution/certificates/:id/xml')
  viewCertificateXml(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ctx = this.requireIssuerSession(req, res);
    if (!ctx) return;

    const cert = this.certificatesService.getCertificateById(id);
    if (!cert || cert.institutionId !== ctx.institution.id) {
      throw new NotFoundException('Certificate not found');
    }

    const { xml } = this.certificatesService.generateXmlFromIssuerRecord(
      cert.documentUri,
    );
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    return res.send(xml);
  }

  // --- Simulated DigiLocker Issuer Pull APIs (docs/official-docs/spec/issuer.yaml) ---

  private escapeXml(val: string | undefined | null): string {
    return String(val || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private extractXmlBody(req: Request): string {
    if (typeof req.body === 'string') {
      return req.body;
    }
    if (Buffer.isBuffer(req.body)) {
      return req.body.toString('utf8');
    }
    if (
      req.body &&
      typeof req.body === 'object' &&
      Object.keys(req.body).length > 0
    ) {
      return JSON.stringify(req.body);
    }
    return '';
  }

  @Post(['/issuer/pulluri', '/issuer/:issuerId/pulluri'])
  @HttpCode(200)
  pullUri(
    @Req() req: Request,
    @Res() res: Response,
    @Param('issuerId') pathIssuerId?: string,
  ) {
    const rawXml = this.extractXmlBody(req);
    let parsed: any;
    try {
      parsed = this.xmlParser.parse(rawXml);
    } catch {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      return res.send(
        `<?xml version="1.0" encoding="UTF-8"?><PullURIResponse><ResponseStatus Status="0" ts="${new Date().toISOString()}" txn="invalid"/></PullURIResponse>`,
      );
    }

    const root = parsed?.PullURIRequest || parsed;
    const ts = root?.['@_ts'] || new Date().toISOString();
    const txn = root?.['@_txn'] || '';
    const orgId = pathIssuerId || root?.['@_orgId'] || '';
    const format = (root?.['@_format'] || 'pdf').toLowerCase();
    const docDetails = root?.DocDetails || {};

    const docType = docDetails.DocType ? String(docDetails.DocType) : undefined;
    const digiLockerId = docDetails.DigiLockerId
      ? String(docDetails.DigiLockerId)
      : undefined;
    const fullName = docDetails.FullName
      ? String(docDetails.FullName)
      : undefined;
    const dob = docDetails.DOB ? String(docDetails.DOB) : undefined;
    const udf1 = docDetails.UDF1 ? String(docDetails.UDF1) : undefined;

    const record = this.certificatesService.findIssuerRecordForPullUri({
      orgId: orgId || undefined,
      docType,
      digiLockerId,
      fullName,
      dob,
      udf1,
    });

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');

    if (!record || record.status === 'REVOKED') {
      return res.send(
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<PullURIResponse>',
          `  <ResponseStatus Status="0" ts="${this.escapeXml(
            ts,
          )}" txn="${this.escapeXml(txn)}"/>`,
          '</PullURIResponse>',
        ].join('\n'),
      );
    }

    let docContentB64 = '';
    let dataContentB64 = '';

    if (format === 'pdf' || format === 'both' || !format) {
      if (record.file_key) {
        const pdfBuf = this.certificatesService.readDocumentFileBuffer(
          record.file_key,
        );
        docContentB64 = pdfBuf.toString('base64');
      }
    }
    if (format === 'xml' || format === 'both') {
      const { xml } = this.certificatesService.generateXmlFromIssuerRecord(
        record.document_uri,
      );
      dataContentB64 = Buffer.from(xml, 'utf8').toString('base64');
    }

    this.auditService.log({
      actorType: 'system',
      actorId: orgId || record.issuer_id,
      action: 'ISSUER_PULL_URI',
      resourceType: 'issuer_record',
      resourceId: record.document_uri,
    });

    return res.send(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<PullURIResponse>',
        `  <ResponseStatus Status="1" ts="${this.escapeXml(
          ts,
        )}" txn="${this.escapeXml(txn)}"/>`,
        '  <DocDetails>',
        `    <DocType>${this.escapeXml(record.certificate_type)}</DocType>`,
        `    <DigiLockerId>${this.escapeXml(record.trainee_id)}</DigiLockerId>`,
        `    <FullName>${this.escapeXml(record.student_name)}</FullName>`,
        `    <DOB>${this.escapeXml(record.student_dob || dob || '')}</DOB>`,
        `    <UDF1>${this.escapeXml(udf1 || record.certificate_id)}</UDF1>`,
        `    <URI>${this.escapeXml(record.document_uri)}</URI>`,
        docContentB64 ? `    <DocContent>${docContentB64}</DocContent>` : '',
        dataContentB64
          ? `    <DataContent>${dataContentB64}</DataContent>`
          : '',
        '  </DocDetails>',
        '</PullURIResponse>',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }

  @Post(['/issuer/pulldoc', '/issuer/:issuerId/pulldoc'])
  @HttpCode(200)
  pullDoc(
    @Req() req: Request,
    @Res() res: Response,
    @Param('issuerId') pathIssuerId?: string,
  ) {
    const rawXml = this.extractXmlBody(req);
    let parsed: any;
    try {
      parsed = this.xmlParser.parse(rawXml);
    } catch {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      return res.send(
        `<?xml version="1.0" encoding="UTF-8"?><PullDocResponse><ResponseStatus Status="0" ts="${new Date().toISOString()}" txn="invalid"/></PullDocResponse>`,
      );
    }

    const root = parsed?.PullDocRequest || parsed;
    const ts = root?.['@_ts'] || new Date().toISOString();
    const txn = root?.['@_txn'] || '';
    const orgId = pathIssuerId || root?.['@_orgId'] || '';
    const format = (root?.['@_format'] || 'pdf').toLowerCase();
    const docDetails = root?.DocDetails || {};
    const uri = docDetails.URI ? String(docDetails.URI) : '';
    const digiLockerId = docDetails.DigiLockerId
      ? String(docDetails.DigiLockerId)
      : undefined;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');

    if (!uri) {
      return res.send(
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<PullDocResponse>',
          `  <ResponseStatus Status="0" ts="${this.escapeXml(
            ts,
          )}" txn="${this.escapeXml(txn)}"/>`,
          '</PullDocResponse>',
        ].join('\n'),
      );
    }

    const record = this.certificatesService.findIssuerRecordForPullDoc({
      uri,
      orgId: orgId || undefined,
      digiLockerId,
    });

    if (!record) {
      return res.send(
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<PullDocResponse>',
          `  <ResponseStatus Status="0" ts="${this.escapeXml(
            ts,
          )}" txn="${this.escapeXml(txn)}"/>`,
          '</PullDocResponse>',
        ].join('\n'),
      );
    }

    let docContentB64 = '';
    let dataContentB64 = '';

    if (format === 'pdf' || format === 'both' || !format) {
      if (record.file_key) {
        const pdfBuf = this.certificatesService.readDocumentFileBuffer(
          record.file_key,
        );
        docContentB64 = pdfBuf.toString('base64');
      }
    }
    if (format === 'xml' || format === 'both') {
      const { xml } = this.certificatesService.generateXmlFromIssuerRecord(
        record.document_uri,
      );
      dataContentB64 = Buffer.from(xml, 'utf8').toString('base64');
    }

    this.auditService.log({
      actorType: 'system',
      actorId: orgId || record.issuer_id,
      action: 'ISSUER_PULL_DOC',
      resourceType: 'issuer_record',
      resourceId: record.document_uri,
    });

    return res.send(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<PullDocResponse>',
        `  <ResponseStatus Status="1" ts="${this.escapeXml(
          ts,
        )}" txn="${this.escapeXml(txn)}"/>`,
        '  <DocDetails>',
        docContentB64 ? `    <DocContent>${docContentB64}</DocContent>` : '',
        dataContentB64
          ? `    <DataContent>${dataContentB64}</DataContent>`
          : '',
        '  </DocDetails>',
        '</PullDocResponse>',
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }
}
