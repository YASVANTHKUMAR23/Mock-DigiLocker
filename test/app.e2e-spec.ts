import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as request from 'supertest';
import { XMLParser } from 'fast-xml-parser';
import { AppModule } from '../src/app.module';
import { resetCachedConfig } from '../src/config/app-config';
import { configureApp } from '../src/main';
import { PdfGeneratorService } from '../src/certificates/pdf-generator.service';

function createPkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');
  return { verifier, challenge };
}

function decodeJwtPayload(jwt: string): Record<string, any> {
  const parts = jwt.split('.');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
}

describe('Mock DigiLocker Integration & E2E', () => {
  let app: INestApplication;
  let tempDir: string;
  let serverUrl: string;
  const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdl-e2e-'));
    process.env.DATABASE_PATH = path.join(tempDir, 'test.sqlite');
    process.env.STORAGE_DIR = path.join(tempDir, 'uploads');
    process.env.PORT = '0';
    process.env.ISSUER_URL = 'http://127.0.0.1';
    process.env.OIDC_REQUESTER_CLIENT_ID = 'capacity-connect';
    process.env.OIDC_REQUESTER_AUTH_METHOD = 'none';
    process.env.OIDC_REQUESTER_REDIRECT_URIS =
      'http://localhost:3000/api/auth/digilocker/callback,http://127.0.0.1/callback';
    process.env.SEED_ON_START = 'true';
    resetCachedConfig();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const nestApp =
      moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(nestApp);
    await nestApp.init();
    await nestApp.listen(0);
    app = nestApp;
    const addr = app.getHttpServer().address();
    serverUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    delete process.env.DATABASE_PATH;
    delete process.env.STORAGE_DIR;
    delete process.env.PORT;
    delete process.env.ISSUER_URL;
    delete process.env.OIDC_REQUESTER_CLIENT_ID;
    delete process.env.OIDC_REQUESTER_AUTH_METHOD;
    delete process.env.OIDC_REQUESTER_REDIRECT_URIS;
    resetCachedConfig();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function runOidcAuthCodeFlow(options: {
    username: string;
    password: string;
    scope: string;
    clientId?: string;
    redirectUri?: string;
    state?: string;
    nonce?: string;
    approveConsent?: boolean;
  }) {
    const agent = request.agent(app.getHttpServer());
    const clientId = options.clientId || 'capacity-connect';
    const redirectUri =
      options.redirectUri ||
      'http://localhost:3000/api/auth/digilocker/callback';
    const state =
      options.state || `st-${crypto.randomBytes(8).toString('hex')}`;
    const nonce =
      options.nonce || `nn-${crypto.randomBytes(8).toString('hex')}`;
    const pkce = createPkcePair();

    const authRes = await agent.get('/oidc/auth').query({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: options.scope,
      state,
      nonce,
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
    });

    expect(authRes.status).toBe(303);
    const interactionPath = new URL(authRes.headers.location, serverUrl)
      .pathname;
    expect(interactionPath).toMatch(/^\/interaction\//);

    const loginPage = await agent.get(interactionPath);
    expect(loginPage.status).toBe(200);
    expect(loginPage.text).toContain('Sign in');

    const loginPost = await agent
      .post(interactionPath)
      .type('form')
      .send({ user: options.username, password: options.password });

    expect(loginPost.status).toBe(303);
    const resumeAuthUrl = new URL(loginPost.headers.location, serverUrl);
    const resumeRes = await agent.get(
      resumeAuthUrl.pathname + resumeAuthUrl.search,
    );
    expect(resumeRes.status).toBe(303);
    const consentPath = new URL(resumeRes.headers.location, serverUrl).pathname;

    const consentPage = await agent.get(consentPath);
    expect(consentPage.status).toBe(200);
    expect(consentPage.text).toContain('Capacity Connect');

    if (options.approveConsent === false) {
      const abortRes = await agent.get(`${consentPath}/abort`);
      expect(abortRes.status).toBe(303);
      const finishUrl = new URL(abortRes.headers.location, serverUrl);
      const callbackRes = await agent.get(
        finishUrl.pathname + finishUrl.search,
      );
      return {
        callbackLocation: callbackRes.headers.location as string,
        state,
        nonce,
        pkce,
        redirectUri,
        clientId,
      };
    }

    const confirmRes = await agent.post(`${consentPath}/confirm`);
    expect(confirmRes.status).toBe(303);
    const finishUrl = new URL(confirmRes.headers.location, serverUrl);
    const finalRes = await agent.get(finishUrl.pathname + finishUrl.search);
    expect(finalRes.status).toBe(303);

    return {
      callbackLocation: finalRes.headers.location as string,
      state,
      nonce,
      pkce,
      redirectUri,
      clientId,
    };
  }

  it('serves the wired home page, static CSS, health check, and OIDC discovery', async () => {
    const homeRes = await request(app.getHttpServer()).get('/');
    expect(homeRes.status).toBe(200);
    expect(homeRes.text).toContain('Mock DigiLocker');
    expect(homeRes.text).toContain('/institution/login');
    expect(homeRes.text).toContain('/locker/login');

    const cssRes = await request(app.getHttpServer()).get('/style.css');
    expect(cssRes.status).toBe(200);
    expect(cssRes.text).toContain('--mdl-primary');

    const healthRes = await request(app.getHttpServer()).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');

    const discRes = await request(app.getHttpServer()).get(
      '/oidc/.well-known/openid-configuration',
    );
    expect(discRes.status).toBe(200);
    expect(discRes.body.scopes_supported).toContain('documents:issued:read');
    expect(discRes.body.code_challenge_methods_supported).toContain('S256');
  });

  it('enforces PKCE S256 on /oidc/auth and rejects missing code_challenge', async () => {
    const res = await request(app.getHttpServer()).get('/oidc/auth').query({
      client_id: 'capacity-connect',
      response_type: 'code',
      redirect_uri: 'http://localhost:3000/api/auth/digilocker/callback',
      scope: 'openid profile documents:issued:read',
      state: 'state-no-pkce',
      nonce: 'nonce-1',
    });

    expect(res.status).toBe(303);
    const redirect = new URL(res.headers.location);
    expect(redirect.searchParams.get('error')).toBe('invalid_request');
    expect(redirect.searchParams.get('state')).toBe('state-no-pkce');
  });

  it('rejects unknown accounts and wrong passwords on OIDC login and issuer login', async () => {
    const agent = request.agent(app.getHttpServer());
    const pkce = createPkcePair();
    const authRes = await agent.get('/oidc/auth').query({
      client_id: 'capacity-connect',
      response_type: 'code',
      redirect_uri: 'http://localhost:3000/api/auth/digilocker/callback',
      scope: 'openid',
      state: 'st-bad-login',
      nonce: 'nn-bad-login',
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
    });
    const interactionPath = new URL(authRes.headers.location, serverUrl)
      .pathname;

    const badPass = await agent
      .post(interactionPath)
      .type('form')
      .send({ user: 'trainee01', password: 'WrongPassword!' });
    expect(badPass.status).toBe(401);
    expect(badPass.text).toContain('Invalid username or password');

    const unknownUser = await agent
      .post(interactionPath)
      .type('form')
      .send({ user: 'nobody_exists', password: 'Trainee@123' });
    expect(unknownUser.status).toBe(401);

    const badIssuer = await request(app.getHttpServer())
      .post('/institution/login')
      .type('form')
      .send({ username: 'issuer01', password: 'WrongIssuerPassword' });
    expect(badIssuer.status).toBe(401);
    expect(badIssuer.text).toContain(
      'Invalid issuer administrator credentials',
    );
  });

  it('propagates state and access_denied when trainee denies OIDC consent', async () => {
    const result = await runOidcAuthCodeFlow({
      username: 'trainee01',
      password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      scope: 'openid profile documents:issued:read',
      state: 'deny-state-xyz',
      approveConsent: false,
    });

    const redirect = new URL(result.callbackLocation);
    expect(redirect.searchParams.get('error')).toBe('access_denied');
    expect(redirect.searchParams.get('state')).toBe('deny-state-xyz');
  });

  it('rejects wrong PKCE verifier and issues opaque access token + claims for valid flow', async () => {
    const flow = await runOidcAuthCodeFlow({
      username: 'trainee01',
      password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      scope: 'openid profile email documents:issued:read',
      state: 'state-pkce-check',
      nonce: 'nonce-pkce-check',
      approveConsent: true,
    });

    const redirect = new URL(flow.callbackLocation);
    expect(redirect.searchParams.get('state')).toBe('state-pkce-check');
    const code = redirect.searchParams.get('code')!;
    expect(code).toBeTruthy();

    // Wrong verifier must fail
    const badTokenRes = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: flow.redirectUri,
        client_id: flow.clientId,
        code_verifier: 'wrong_verifier_value_that_does_not_match_1234567890',
      });
    expect(badTokenRes.status).toBe(400);
    expect(['invalid_grant', 'invalid_request']).toContain(
      badTokenRes.body.error,
    );

    // Note: oidc-provider consumes/invalidates code on failed PKCE or replay, so re-authorize cleanly
    const flow2 = await runOidcAuthCodeFlow({
      username: 'trainee01',
      password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      scope: 'openid profile email documents:issued:read',
      state: 'state-valid-1',
      nonce: 'nonce-valid-1',
      approveConsent: true,
    });
    const code2 = new URL(flow2.callbackLocation).searchParams.get('code')!;

    const tokenRes = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code: code2,
        redirect_uri: flow2.redirectUri,
        client_id: flow2.clientId,
        code_verifier: flow2.pkce.verifier,
      });
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.body.access_token).toBeTruthy();
    expect(tokenRes.body.id_token).toBeTruthy();
    expect(tokenRes.body.scope).toContain('documents:issued:read');

    const idClaims = decodeJwtPayload(tokenRes.body.id_token);
    expect(idClaims.sub).toBe('11111111-1111-4111-8111-000000000001');
    expect(idClaims.nonce).toBe('nonce-valid-1');
    expect(idClaims.name).toBe('Aarav Sharma');
    expect(idClaims.email).toBe('aarav.sharma@demo.local');
  });

  it('enforces opaque token validation, scope checks, ownership, filtering, pagination, PDF & XML retrieval', async () => {
    // 1. Token WITHOUT documents:issued:read
    const narrowFlow = await runOidcAuthCodeFlow({
      username: 'trainee01',
      password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      scope: 'openid profile',
      approveConsent: true,
    });
    const narrowCode = new URL(narrowFlow.callbackLocation).searchParams.get(
      'code',
    )!;
    const narrowTokRes = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code: narrowCode,
        redirect_uri: narrowFlow.redirectUri,
        client_id: narrowFlow.clientId,
        code_verifier: narrowFlow.pkce.verifier,
      });
    const narrowToken = narrowTokRes.body.access_token;

    // Invalid token -> 401
    const noTokenRes = await request(app.getHttpServer()).get(
      '/oauth2/2/files/issued',
    );
    expect(noTokenRes.status).toBe(401);

    const badTokenRes = await request(app.getHttpServer())
      .get('/oauth2/2/files/issued')
      .set('Authorization', 'Bearer invalid-opaque-token-123');
    expect(badTokenRes.status).toBe(401);

    // Insufficient scope -> 403
    const insufficientRes = await request(app.getHttpServer())
      .get('/oauth2/2/files/issued')
      .set('Authorization', `Bearer ${narrowToken}`);
    expect(insufficientRes.status).toBe(403);
    expect(insufficientRes.body.error).toBe('insufficient_scope');

    // 2. Full scope token for trainee01
    const flow = await runOidcAuthCodeFlow({
      username: 'trainee01',
      password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      scope: 'openid profile email documents:issued:read',
      approveConsent: true,
    });
    const code = new URL(flow.callbackLocation).searchParams.get('code')!;
    const tokRes = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: flow.redirectUri,
        client_id: flow.clientId,
        code_verifier: flow.pkce.verifier,
      });
    const accessToken = tokRes.body.access_token;

    // List issued documents
    const listRes = await request(app.getHttpServer())
      .get('/oauth2/2/files/issued')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.resource).toBe('issued');
    expect(listRes.body.items.length).toBeGreaterThanOrEqual(3);
    // Must not expose self-uploaded resume
    const uris = listRes.body.items.map((i: any) => i.uri);
    expect(uris.some((u: string) => u.startsWith('uploaded-'))).toBe(false);
    // Must not include trainee02's certificate
    expect(uris).not.toContain('in.edu.demotech-DIPLO-CERT-ISS003-2025-0003');

    // Filter by issuerId and pagination
    const filtered = await request(app.getHttpServer())
      .get('/oauth2/2/files/issued')
      .query({ issuerId: 'ISS-001', page: '1', limit: '1' })
      .set('Authorization', `Bearer ${accessToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.items[0].issuerid).toBe('ISS-001');
    expect(filtered.body.pagination.limit).toBe(1);

    // Retrieve PDF
    const targetUri = 'in.edu.demouniv-DEGREE-CERT-ISS001-2025-0001';
    const pdfRes = await request(app.getHttpServer())
      .get(`/oauth2/1/file/${encodeURIComponent(targetUri)}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).subarray(0, 5).toString('ascii')).toBe(
      '%PDF-',
    );

    // Retrieve XML
    const xmlRes = await request(app.getHttpServer())
      .get(`/oauth2/1/xml/${encodeURIComponent(targetUri)}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(xmlRes.status).toBe(200);
    expect(xmlRes.headers['content-type']).toContain('application/xml');
    const parsedXml = xmlParser.parse(xmlRes.text);
    expect(parsedXml.Certificate['@_certificateId']).toBe(
      'CERT-ISS001-2025-0001',
    );
    expect(parsedXml.Certificate.IssuedTo.Person['@_name']).toBe(
      'Aarav Sharma',
    );

    // Cross-user unauthorized document access -> 403
    const otherUserUri = 'in.edu.demotech-DIPLO-CERT-ISS003-2025-0003';
    const crossPdfRes = await request(app.getHttpServer())
      .get(`/oauth2/1/file/${encodeURIComponent(otherUserUri)}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(crossPdfRes.status).toBe(403);

    // Missing issuer record (Scenario 6 for trainee05)
    const flow5 = await runOidcAuthCodeFlow({
      username: 'trainee05',
      password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      scope: 'openid documents:issued:read',
      approveConsent: true,
    });
    const code5 = new URL(flow5.callbackLocation).searchParams.get('code')!;
    const tok5Res = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code: code5,
        redirect_uri: flow5.redirectUri,
        client_id: flow5.clientId,
        code_verifier: flow5.pkce.verifier,
      });
    const missingRecordXml = await request(app.getHttpServer())
      .get(
        `/oauth2/1/xml/${encodeURIComponent(
          'in.org.demotrain-TRADE-CERT-ISS002-2025-0006',
        )}`,
      )
      .set('Authorization', `Bearer ${tok5Res.body.access_token}`);
    expect(missingRecordXml.status).toBe(404);
    expect(missingRecordXml.body.error).toBe('issuer_record_not_found');
  });

  it('completes full E2E institution issuance -> trainee locker -> OIDC requester retrieval -> revocation -> issuer pull APIs', async () => {
    const pdfGen = new PdfGeneratorService();
    const freshPdf = await pdfGen.generateSimpleDocumentPdf(
      'E2E Issued Certificate',
      [
        'Student: Priya Nair',
        'Course: Cloud Security Engineering',
        'Result: PASS',
      ],
    );

    // 1. Institution admin logs in
    const issuerAgent = request.agent(app.getHttpServer());
    const issuerLogin = await issuerAgent
      .post('/institution/login')
      .type('form')
      .send({
        username: 'issuer01',
        password: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@123',
      });
    expect(issuerLogin.status).toBe(302);
    expect(issuerLogin.headers.location).toBe('/institution');

    // 2. Institution issues a certificate to trainee02
    const issueRes = await issuerAgent
      .post('/institution/issue')
      .field('traineeId', '11111111-1111-4111-8111-000000000002')
      .field('studentName', 'Priya Nair')
      .field('studentId', 'DU-2026-E2E-99')
      .field('studentDob', '22-08-2000')
      .field('qualification', 'E2E Cloud Security Certificate')
      .field('course', 'Cloud Security Engineering')
      .field('certificateType', 'DEGREE')
      .field('examinationName', 'E2E Assessment')
      .field('examinationMonth', 'DEC')
      .field('examinationYear', '2026')
      .field('issueDate', '2026-12-01')
      .field('result', 'PASS')
      .field('marksTotal', '480')
      .field('marksMax', '500')
      .field('cgpa', '9.6')
      .field('grade', 'A+')
      .attach('certificatePdf', freshPdf, {
        filename: 'e2e_cert.pdf',
        contentType: 'application/pdf',
      });

    expect(issueRes.status).toBe(302);
    const certDetailPath = issueRes.headers.location as string;
    expect(certDetailPath).toMatch(/^\/institution\/certificates\//);

    // 3. Trainee logs into /locker and sees the issued certificate
    const traineeAgent = request.agent(app.getHttpServer());
    const traineeLogin = await traineeAgent
      .post('/locker/login')
      .type('form')
      .send({
        username: 'trainee02',
        password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      });
    expect(traineeLogin.status).toBe(302);

    const lockerIssued = await traineeAgent.get('/locker/issued');
    expect(lockerIssued.status).toBe(200);
    expect(lockerIssued.text).toContain('E2E Cloud Security Certificate');

    // 4-6. OIDC flow as trainee02
    const flow = await runOidcAuthCodeFlow({
      username: 'trainee02',
      password: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      scope: 'openid profile email documents:issued:read',
      approveConsent: true,
    });
    const code = new URL(flow.callbackLocation).searchParams.get('code')!;
    const tokRes = await request(app.getHttpServer())
      .post('/oidc/token')
      .type('form')
      .send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: flow.redirectUri,
        client_id: flow.clientId,
        code_verifier: flow.pkce.verifier,
      });
    const accessToken = tokRes.body.access_token;

    // 7. Requester lists issued certificates and finds the newly issued one
    const listRes = await request(app.getHttpServer())
      .get('/oauth2/2/files/issued')
      .query({ search: 'E2E Cloud Security' })
      .set('Authorization', `Bearer ${accessToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items).toHaveLength(1);
    const issuedItem = listRes.body.items[0];
    expect(issuedItem.status).toBe('ISSUED');

    // 8-9. Requester retrieves PDF & XML
    const pdfRes = await request(app.getHttpServer())
      .get(`/oauth2/1/file/${encodeURIComponent(issuedItem.uri)}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(pdfRes.status).toBe(200);
    expect(Buffer.from(pdfRes.body).equals(freshPdf)).toBe(true);

    const xmlBefore = await request(app.getHttpServer())
      .get(`/oauth2/1/xml/${encodeURIComponent(issuedItem.uri)}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(xmlBefore.status).toBe(200);
    expect(xmlParser.parse(xmlBefore.text).Certificate['@_status']).toBe('A');

    // Simulated Issuer PullDoc XML API
    const pullDocXmlReq = `<?xml version="1.0" encoding="UTF-8"?>
      <PullDocRequest ver="1.0" ts="2026-12-06T12:00:00Z" txn="txn-123" orgId="in.edu.demouniv" format="both">
        <DocDetails>
          <URI>${issuedItem.uri}</URI>
          <DigiLockerId>11111111-1111-4111-8111-000000000002</DigiLockerId>
        </DocDetails>
      </PullDocRequest>`;
    const pullDocRes = await request(app.getHttpServer())
      .post('/issuer/pulldoc')
      .set('Content-Type', 'application/xml')
      .send(pullDocXmlReq);
    expect(pullDocRes.status).toBe(200);
    const parsedPullDoc = xmlParser.parse(pullDocRes.text);
    expect(parsedPullDoc.PullDocResponse.ResponseStatus['@_Status']).toBe('1');
    expect(parsedPullDoc.PullDocResponse.DocDetails.DocContent).toBeTruthy();
    expect(parsedPullDoc.PullDocResponse.DocDetails.DataContent).toBeTruthy();

    // 10. Institution revokes the certificate
    const revokeRes = await issuerAgent
      .post(`${certDetailPath}/revoke`)
      .type('form')
      .send({ reason: 'E2E revocation test' });
    expect(revokeRes.status).toBe(302);

    // 11. Subsequent authorized retrieval reflects REVOKED status
    const listAfter = await request(app.getHttpServer())
      .get('/oauth2/2/files/issued')
      .query({ search: 'E2E Cloud Security' })
      .set('Authorization', `Bearer ${accessToken}`);
    expect(listAfter.status).toBe(200);
    expect(listAfter.body.items[0].status).toBe('REVOKED');

    const xmlAfter = await request(app.getHttpServer())
      .get(`/oauth2/1/xml/${encodeURIComponent(issuedItem.uri)}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(xmlAfter.status).toBe(200);
    expect(xmlParser.parse(xmlAfter.text).Certificate['@_status']).toBe('R');

    // Issuer PullURI denies active pull for revoked record
    const pullUriReq = `<?xml version="1.0" encoding="UTF-8"?>
      <PullURIRequest ver="1.0" ts="2026-12-06T12:05:00Z" txn="txn-456" orgId="in.edu.demouniv" format="pdf">
        <DocDetails>
          <DocType>DEGREE</DocType>
          <DigiLockerId>11111111-1111-4111-8111-000000000002</DigiLockerId>
          <UDF1>${issuedItem.certificateId}</UDF1>
        </DocDetails>
      </PullURIRequest>`;
    const pullUriRes = await request(app.getHttpServer())
      .post('/issuer/pulluri')
      .set('Content-Type', 'application/xml')
      .send(pullUriReq);
    expect(pullUriRes.status).toBe(200);
    expect(
      xmlParser.parse(pullUriRes.text).PullURIResponse.ResponseStatus[
        '@_Status'
      ],
    ).toBe('0');
  });
});
