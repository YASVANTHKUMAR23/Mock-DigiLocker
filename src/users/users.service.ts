import { ConflictException, Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { DatabaseService } from '../database/database.service';
import { hashPassword, verifyPassword } from '../common/crypto.util';

export type UserRole = 'trainee' | 'admin';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED';

export interface UserAddress {
  line1?: string;
  line2?: string;
  locality?: string;
  district?: string;
  state?: string;
  pin?: string;
  country?: string;
}

export interface MockUser {
  id: string;
  username: string;
  role: UserRole;
  name: string;
  email: string;
  phone: string | null;
  dob: string | null;
  gender: 'M' | 'F' | 'T';
  address: UserAddress | null;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUserInput {
  id?: string;
  username: string;
  password: string;
  role?: UserRole;
  name: string;
  email: string;
  phone?: string;
  dob?: string;
  gender?: 'M' | 'F' | 'T';
  address?: UserAddress;
  status?: AccountStatus;
}

export interface MockConsentRecord {
  id: string;
  accountId: string;
  clientId: string;
  grantedScopes: string;
  status: 'GRANTED' | 'DENIED' | 'REVOKED';
  consentTimestamp: string;
}

@Injectable()
export class UsersService {
  constructor(private readonly dbService: DatabaseService) {}

  private mapRow(row: Record<string, any> | undefined): MockUser | null {
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      username: row.username,
      role: row.role as UserRole,
      name: row.name,
      email: row.email,
      phone: row.phone || null,
      dob: row.dob || null,
      gender: (row.gender || 'M') as 'M' | 'F' | 'T',
      address: row.address_json ? JSON.parse(row.address_json) : null,
      status: row.status as AccountStatus,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  createUser(input: CreateUserInput): MockUser {
    const existing = this.findByUsername(input.username);
    if (existing) {
      throw new ConflictException(
        `Username '${input.username}' already exists`,
      );
    }
    const id = input.id || crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(input.password);

    this.dbService.db
      .prepare(
        `INSERT INTO mock_users (id, username, password_hash, role, name, email, phone, dob, gender, address_json, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.username.trim(),
        passwordHash,
        input.role || 'trainee',
        input.name.trim(),
        input.email.trim(),
        input.phone || null,
        input.dob || null,
        input.gender || 'M',
        input.address ? JSON.stringify(input.address) : null,
        input.status || 'ACTIVE',
        now,
        now,
      );

    return this.findById(id)!;
  }

  upsertSeedUser(input: CreateUserInput): MockUser {
    const existing = this.findByUsername(input.username);
    if (existing) {
      return existing;
    }
    return this.createUser(input);
  }

  findById(id: string): MockUser | null {
    const row = this.dbService.db
      .prepare('SELECT * FROM mock_users WHERE id = ?')
      .get(id);
    return this.mapRow(row);
  }

  findByUsername(username: string): MockUser | null {
    if (!username) {
      return null;
    }
    const row = this.dbService.db
      .prepare('SELECT * FROM mock_users WHERE username = ?')
      .get(username.trim());
    return this.mapRow(row);
  }

  authenticate(
    username: string,
    password: string,
    requiredRole?: UserRole,
  ): MockUser | null {
    if (!username || !password) {
      return null;
    }
    const row = this.dbService.db
      .prepare('SELECT * FROM mock_users WHERE username = ?')
      .get(username.trim());
    if (!row) {
      return null;
    }
    if (row.status !== 'ACTIVE') {
      return null;
    }
    if (requiredRole && row.role !== requiredRole) {
      return null;
    }
    if (!verifyPassword(password, row.password_hash)) {
      return null;
    }
    return this.mapRow(row);
  }

  listTrainees(): MockUser[] {
    const rows = this.dbService.db
      .prepare(
        `SELECT * FROM mock_users WHERE role = 'trainee' ORDER BY username ASC`,
      )
      .all();
    return rows.map((r) => this.mapRow(r)!);
  }

  listAllUsers(): MockUser[] {
    const rows = this.dbService.db
      .prepare('SELECT * FROM mock_users ORDER BY role ASC, username ASC')
      .all();
    return rows.map((r) => this.mapRow(r)!);
  }

  updateStatus(id: string, status: AccountStatus): MockUser | null {
    const now = new Date().toISOString();
    this.dbService.db
      .prepare('UPDATE mock_users SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, now, id);
    return this.findById(id);
  }

  recordConsent(
    accountId: string,
    clientId: string,
    grantedScopes: string,
    status: 'GRANTED' | 'DENIED' | 'REVOKED',
  ): MockConsentRecord {
    const id = crypto.randomUUID();
    const consentTimestamp = new Date().toISOString();
    this.dbService.db
      .prepare(
        `INSERT INTO mock_consents (id, account_id, client_id, granted_scopes, status, consent_timestamp)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, accountId, clientId, grantedScopes, status, consentTimestamp);

    return {
      id,
      accountId,
      clientId,
      grantedScopes,
      status,
      consentTimestamp,
    };
  }

  listConsentsForUser(accountId: string): MockConsentRecord[] {
    const rows = this.dbService.db
      .prepare(
        `SELECT * FROM mock_consents WHERE account_id = ? ORDER BY consent_timestamp DESC`,
      )
      .all(accountId);
    return rows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      clientId: r.client_id,
      grantedScopes: r.granted_scopes,
      status: r.status as 'GRANTED' | 'DENIED' | 'REVOKED',
      consentTimestamp: r.consent_timestamp,
    }));
  }

  revokeConsent(consentId: string, accountId: string): boolean {
    const res = this.dbService.db
      .prepare(
        `UPDATE mock_consents SET status = 'REVOKED' WHERE id = ? AND account_id = ?`,
      )
      .run(consentId, accountId);
    return Number(res.changes) > 0;
  }

  async findOidcAccount(sub: string) {
    const user = this.findById(sub);
    if (!user || user.status !== 'ACTIVE') {
      return undefined;
    }
    return {
      accountId: user.id,
      async claims(_use: string, scope: string) {
        const scopes = new Set((scope || '').split(' ').filter(Boolean));
        const claims: Record<string, any> = {
          sub: user.id,
        };
        if (scopes.has('profile')) {
          claims.name = user.name;
          claims.given_name = user.name.split(' ')[0];
          if (user.dob) {
            claims.birthdate = user.dob;
          }
          if (user.gender) {
            claims.gender = user.gender;
          }
        }
        if (scopes.has('email')) {
          claims.email = user.email;
        }
        if (scopes.has('phone') && user.phone) {
          claims.phone_number = user.phone;
        }
        if (scopes.has('address') && user.address) {
          claims.address = {
            street_address: [user.address.line1, user.address.line2]
              .filter(Boolean)
              .join(', '),
            locality: user.address.locality || user.address.district || '',
            region: user.address.state || '',
            postal_code: user.address.pin || '',
            country: user.address.country || 'IN',
          };
        }
        return claims;
      },
    };
  }
}
