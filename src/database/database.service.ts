import { Injectable, OnModuleDestroy } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { getAppConfig } from '../config/app-config';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  public readonly db: DatabaseSync;

  constructor() {
    const config = getAppConfig();
    const dbPath = config.databasePath;
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  onModuleDestroy() {
    try {
      this.db.close();
    } catch {
      // Ignore if already closed
    }
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS oidc_store (
        model TEXT NOT NULL,
        id TEXT NOT NULL,
        payload TEXT NOT NULL,
        grant_id TEXT,
        user_code TEXT,
        uid TEXT,
        expires_at INTEGER,
        consumed_at INTEGER,
        PRIMARY KEY (model, id)
      );
      CREATE INDEX IF NOT EXISTS idx_oidc_store_grant_id ON oidc_store(grant_id);
      CREATE INDEX IF NOT EXISTS idx_oidc_store_user_code ON oidc_store(user_code);
      CREATE INDEX IF NOT EXISTS idx_oidc_store_uid ON oidc_store(uid);
      CREATE INDEX IF NOT EXISTS idx_oidc_store_expires_at ON oidc_store(expires_at);

      CREATE TABLE IF NOT EXISTS oidc_clients (
        client_id TEXT PRIMARY KEY,
        client_name TEXT NOT NULL,
        description TEXT,
        client_secret TEXT,
        token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none',
        redirect_uris_json TEXT NOT NULL,
        allowed_scopes_json TEXT NOT NULL,
        require_pkce INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mock_users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'trainee',
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT,
        dob TEXT,
        gender TEXT DEFAULT 'M',
        address_json TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mock_institutions (
        id TEXT PRIMARY KEY,
        issuer_id TEXT UNIQUE NOT NULL,
        org_id TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        institution_type TEXT NOT NULL,
        address TEXT NOT NULL,
        contact_email TEXT NOT NULL,
        contact_phone TEXT,
        api_key_hash TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        is_simulated INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mock_issuer_admins (
        id TEXT PRIMARY KEY,
        institution_id TEXT NOT NULL REFERENCES mock_institutions(id) ON DELETE CASCADE,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS portal_sessions (
        id TEXT PRIMARY KEY,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        institution_id TEXT,
        expires_at INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_portal_sessions_expires ON portal_sessions(expires_at);

      CREATE TABLE IF NOT EXISTS mock_documents (
        id TEXT PRIMARY KEY,
        document_uri TEXT UNIQUE NOT NULL,
        category TEXT NOT NULL,
        owner_id TEXT NOT NULL REFERENCES mock_users(id) ON DELETE CASCADE,
        file_key TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        sha256_hash TEXT NOT NULL,
        document_type TEXT NOT NULL,
        description TEXT NOT NULL,
        metadata_json TEXT,
        upload_date TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mock_documents_owner_cat ON mock_documents(owner_id, category);

      CREATE TABLE IF NOT EXISTS issued_certificates (
        id TEXT PRIMARY KEY,
        certificate_id TEXT UNIQUE NOT NULL,
        document_id TEXT UNIQUE NOT NULL REFERENCES mock_documents(id) ON DELETE CASCADE,
        document_uri TEXT UNIQUE NOT NULL,
        institution_id TEXT NOT NULL REFERENCES mock_institutions(id),
        issuer_id TEXT NOT NULL,
        trainee_id TEXT NOT NULL REFERENCES mock_users(id),
        student_name TEXT NOT NULL,
        student_id TEXT NOT NULL,
        student_dob TEXT,
        institution_name TEXT NOT NULL,
        qualification TEXT NOT NULL,
        course TEXT NOT NULL,
        certificate_type TEXT NOT NULL,
        examination_name TEXT,
        examination_month TEXT,
        examination_year TEXT,
        issue_date TEXT NOT NULL,
        result TEXT,
        marks_total TEXT,
        marks_max TEXT,
        percentage TEXT,
        cgpa TEXT,
        cgpa_max TEXT,
        grade TEXT,
        subjects_json TEXT,
        original_record_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ISSUED',
        status_reason TEXT,
        revoked_at TEXT,
        status_updated_at TEXT NOT NULL,
        original_file_ref TEXT NOT NULL,
        scenario_tag TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_issued_certs_trainee ON issued_certificates(trainee_id);
      CREATE INDEX IF NOT EXISTS idx_issued_certs_institution ON issued_certificates(institution_id);
      CREATE INDEX IF NOT EXISTS idx_issued_certs_uri ON issued_certificates(document_uri);

      CREATE TABLE IF NOT EXISTS issuer_records (
        id TEXT PRIMARY KEY,
        certificate_id TEXT UNIQUE NOT NULL,
        document_uri TEXT UNIQUE NOT NULL,
        institution_id TEXT NOT NULL REFERENCES mock_institutions(id),
        issuer_id TEXT NOT NULL,
        trainee_id TEXT NOT NULL,
        student_name TEXT NOT NULL,
        student_id TEXT NOT NULL,
        student_dob TEXT,
        certificate_type TEXT NOT NULL,
        original_data_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ISSUED',
        status_reason TEXT,
        revoked_at TEXT,
        issued_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_issuer_records_uri ON issuer_records(document_uri);

      CREATE TABLE IF NOT EXISTS mock_consents (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES mock_users(id) ON DELETE CASCADE,
        client_id TEXT NOT NULL,
        granted_scopes TEXT NOT NULL,
        status TEXT NOT NULL,
        consent_timestamp TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mock_consents_account ON mock_consents(account_id);

      CREATE TABLE IF NOT EXISTS mock_audit_logs (
        id TEXT PRIMARY KEY,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        resource_type TEXT,
        resource_id TEXT,
        details_json TEXT,
        timestamp TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mock_audit_logs_ts ON mock_audit_logs(timestamp DESC);
    `);
  }

  private nowEpoch(): number {
    return Math.floor(Date.now() / 1000);
  }

  upsert(
    model: string,
    id: string,
    payload: Record<string, any>,
    expiresIn?: number,
  ) {
    const expiresAt =
      expiresIn && expiresIn > 0 ? this.nowEpoch() + expiresIn : null;
    const grantId = payload.grantId || null;
    const userCode = payload.userCode || null;
    const uid = payload.uid || null;
    const consumedAt = payload.consumed ? this.nowEpoch() : null;

    this.db
      .prepare(
        `INSERT INTO oidc_store (model, id, payload, grant_id, user_code, uid, expires_at, consumed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(model, id) DO UPDATE SET
           payload = excluded.payload,
           grant_id = excluded.grant_id,
           user_code = excluded.user_code,
           uid = excluded.uid,
           expires_at = excluded.expires_at,
           consumed_at = COALESCE(excluded.consumed_at, oidc_store.consumed_at)`,
      )
      .run(
        model,
        id,
        JSON.stringify(payload),
        grantId,
        userCode,
        uid,
        expiresAt,
        consumedAt,
      );
  }

  delete(model: string, id: string) {
    this.db
      .prepare('DELETE FROM oidc_store WHERE model = ? AND id = ?')
      .run(model, id);
  }

  consume(model: string, id: string) {
    const row = this.db
      .prepare('SELECT payload FROM oidc_store WHERE model = ? AND id = ?')
      .get(model, id);
    if (!row) {
      return;
    }
    const payload = JSON.parse(row.payload as string);
    const now = this.nowEpoch();
    payload.consumed = now;
    this.db
      .prepare(
        'UPDATE oidc_store SET payload = ?, consumed_at = ? WHERE model = ? AND id = ?',
      )
      .run(JSON.stringify(payload), now, model, id);
  }

  private parseRow(
    row: Record<string, any> | undefined,
  ): Record<string, any> | undefined {
    if (!row) {
      return undefined;
    }
    if (row.expires_at && Number(row.expires_at) <= this.nowEpoch()) {
      this.delete(row.model, row.id);
      return undefined;
    }
    const parsed = JSON.parse(row.payload as string);
    if (row.consumed_at && !parsed.consumed) {
      parsed.consumed = Number(row.consumed_at);
    }
    return parsed;
  }

  find(model: string, id: string): Record<string, any> | undefined {
    if (!id) {
      return undefined;
    }
    if (model === 'Client') {
      const clientRow = this.db
        .prepare('SELECT * FROM oidc_clients WHERE client_id = ?')
        .get(id);
      if (!clientRow) {
        return undefined;
      }
      const scopes = JSON.parse(
        clientRow.allowed_scopes_json as string,
      ) as string[];
      const metadata: Record<string, any> = {
        client_id: clientRow.client_id,
        client_name: clientRow.client_name,
        response_types: ['code'],
        grant_types: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_method: clientRow.token_endpoint_auth_method,
        application_type: 'web',
        redirect_uris: JSON.parse(clientRow.redirect_uris_json as string),
        scope: scopes.join(' '),
      };
      if (clientRow.client_secret) {
        metadata.client_secret = clientRow.client_secret;
      }
      return metadata;
    }
    const row = this.db
      .prepare('SELECT * FROM oidc_store WHERE model = ? AND id = ?')
      .get(model, id);
    return this.parseRow(row);
  }

  findByUid(model: string, uid: string): Record<string, any> | undefined {
    if (!uid) {
      return undefined;
    }
    const row = this.db
      .prepare('SELECT * FROM oidc_store WHERE model = ? AND uid = ?')
      .get(model, uid);
    return this.parseRow(row);
  }

  findByUserCode(
    model: string,
    userCode: string,
  ): Record<string, any> | undefined {
    if (!userCode) {
      return undefined;
    }
    const row = this.db
      .prepare('SELECT * FROM oidc_store WHERE model = ? AND user_code = ?')
      .get(model, userCode);
    return this.parseRow(row);
  }

  revokeByGrantId(grantId: string) {
    if (!grantId) {
      return;
    }
    this.db.prepare('DELETE FROM oidc_store WHERE grant_id = ?').run(grantId);
  }
}
