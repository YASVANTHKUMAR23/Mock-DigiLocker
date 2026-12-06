import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { DatabaseService } from '../database/database.service';
import { hashPassword, verifyPassword } from '../common/crypto.util';

export interface MockInstitution {
  id: string;
  issuerId: string;
  orgId: string;
  name: string;
  institutionType: string;
  address: string;
  contactEmail: string;
  contactPhone: string | null;
  status: string;
  isSimulated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MockIssuerAdmin {
  id: string;
  institutionId: string;
  username: string;
  name: string;
  email: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInstitutionInput {
  id?: string;
  issuerId: string;
  orgId?: string;
  name: string;
  institutionType: string;
  address: string;
  contactEmail: string;
  contactPhone?: string;
  adminUsername?: string;
  adminPassword?: string;
  adminName?: string;
  adminEmail?: string;
}

@Injectable()
export class InstitutionsService {
  constructor(private readonly dbService: DatabaseService) {}

  private mapInstitution(
    row: Record<string, any> | undefined,
  ): MockInstitution | null {
    if (!row) return null;
    return {
      id: row.id,
      issuerId: row.issuer_id,
      orgId: row.org_id,
      name: row.name,
      institutionType: row.institution_type,
      address: row.address,
      contactEmail: row.contact_email,
      contactPhone: row.contact_phone || null,
      status: row.status,
      isSimulated: Boolean(row.is_simulated),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapAdmin(
    row: Record<string, any> | undefined,
  ): MockIssuerAdmin | null {
    if (!row) return null;
    return {
      id: row.id,
      institutionId: row.institution_id,
      username: row.username,
      name: row.name,
      email: row.email,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  createInstitutionWithAdmin(input: CreateInstitutionInput): {
    institution: MockInstitution;
    admin?: MockIssuerAdmin;
  } {
    const existing = this.findByIssuerId(input.issuerId);
    if (existing) {
      throw new ConflictException(
        `Issuer ID '${input.issuerId}' already exists`,
      );
    }

    const id = input.id || crypto.randomUUID();
    const now = new Date().toISOString();
    const orgId =
      input.orgId ||
      `in.sim.${input.issuerId.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

    this.dbService.db
      .prepare(
        `INSERT INTO mock_institutions (
           id, issuer_id, org_id, name, institution_type, address,
           contact_email, contact_phone, status, is_simulated, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1, ?, ?)`,
      )
      .run(
        id,
        input.issuerId.trim(),
        orgId,
        input.name.trim(),
        input.institutionType.trim(),
        input.address.trim(),
        input.contactEmail.trim(),
        input.contactPhone || null,
        now,
        now,
      );

    let admin: MockIssuerAdmin | undefined;
    if (input.adminUsername && input.adminPassword) {
      admin = this.createIssuerAdmin({
        institutionId: id,
        username: input.adminUsername,
        password: input.adminPassword,
        name: input.adminName || `${input.name} Administrator`,
        email: input.adminEmail || input.contactEmail,
      });
    }

    return {
      institution: this.findById(id)!,
      admin,
    };
  }

  upsertSeedInstitution(input: CreateInstitutionInput): {
    institution: MockInstitution;
    admin?: MockIssuerAdmin;
  } {
    const existing = this.findByIssuerId(input.issuerId);
    if (existing) {
      let admin =
        this.findAdminByUsername(input.adminUsername || '') || undefined;
      if (!admin && input.adminUsername && input.adminPassword) {
        admin = this.createIssuerAdmin({
          institutionId: existing.id,
          username: input.adminUsername,
          password: input.adminPassword,
          name: input.adminName || `${existing.name} Administrator`,
          email: input.adminEmail || existing.contactEmail,
        });
      }
      return { institution: existing, admin };
    }
    return this.createInstitutionWithAdmin(input);
  }

  createIssuerAdmin(input: {
    institutionId: string;
    username: string;
    password: string;
    name: string;
    email: string;
  }): MockIssuerAdmin {
    const existing = this.findAdminByUsername(input.username);
    if (existing) {
      throw new ConflictException(
        `Issuer admin '${input.username}' already exists`,
      );
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(input.password);

    this.dbService.db
      .prepare(
        `INSERT INTO mock_issuer_admins (
           id, institution_id, username, password_hash, name, email, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
      )
      .run(
        id,
        input.institutionId,
        input.username.trim(),
        passwordHash,
        input.name.trim(),
        input.email.trim(),
        now,
        now,
      );

    return this.findAdminById(id)!;
  }

  authenticateAdmin(
    username: string,
    password: string,
  ): { admin: MockIssuerAdmin; institution: MockInstitution } | null {
    if (!username || !password) return null;
    const row = this.dbService.db
      .prepare('SELECT * FROM mock_issuer_admins WHERE username = ?')
      .get(username.trim());
    if (!row || row.status !== 'ACTIVE') {
      return null;
    }
    if (!verifyPassword(password, row.password_hash)) {
      return null;
    }
    const institution = this.findById(row.institution_id);
    if (!institution || institution.status !== 'ACTIVE') {
      return null;
    }
    return {
      admin: this.mapAdmin(row)!,
      institution,
    };
  }

  findById(id: string): MockInstitution | null {
    const row = this.dbService.db
      .prepare('SELECT * FROM mock_institutions WHERE id = ?')
      .get(id);
    return this.mapInstitution(row);
  }

  findByIssuerId(issuerId: string): MockInstitution | null {
    const row = this.dbService.db
      .prepare(
        'SELECT * FROM mock_institutions WHERE issuer_id = ? OR org_id = ?',
      )
      .get(issuerId, issuerId);
    return this.mapInstitution(row);
  }

  findByAnyId(idOrIssuerId: string): MockInstitution {
    const inst =
      this.findById(idOrIssuerId) || this.findByIssuerId(idOrIssuerId);
    if (!inst) {
      throw new NotFoundException('Institution not found');
    }
    return inst;
  }

  findAdminById(id: string): MockIssuerAdmin | null {
    const row = this.dbService.db
      .prepare('SELECT * FROM mock_issuer_admins WHERE id = ?')
      .get(id);
    return this.mapAdmin(row);
  }

  findAdminByUsername(username: string): MockIssuerAdmin | null {
    if (!username) return null;
    const row = this.dbService.db
      .prepare('SELECT * FROM mock_issuer_admins WHERE username = ?')
      .get(username.trim());
    return this.mapAdmin(row);
  }

  listInstitutions(): MockInstitution[] {
    const rows = this.dbService.db
      .prepare('SELECT * FROM mock_institutions ORDER BY issuer_id ASC')
      .all();
    return rows.map((r) => this.mapInstitution(r)!);
  }

  listIssuerAdmins(): (MockIssuerAdmin & {
    institutionName: string;
    issuerId: string;
  })[] {
    const rows = this.dbService.db
      .prepare(
        `SELECT a.*, i.name AS institution_name, i.issuer_id
         FROM mock_issuer_admins a
         JOIN mock_institutions i ON i.id = a.institution_id
         ORDER BY i.issuer_id ASC, a.username ASC`,
      )
      .all();
    return rows.map((r) => ({
      ...this.mapAdmin(r)!,
      institutionName: r.institution_name,
      issuerId: r.issuer_id,
    }));
  }
}
