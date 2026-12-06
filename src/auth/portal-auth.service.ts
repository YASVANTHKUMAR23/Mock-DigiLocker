import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { Request, Response } from 'express';
import { DatabaseService } from '../database/database.service';
import { getAppConfig } from '../config/app-config';
import {
  signSessionValue,
  verifySignedSessionValue,
} from '../common/crypto.util';

export type PortalActorType = 'issuer_admin' | 'trainee' | 'mock_admin';

export interface PortalSession {
  id: string;
  actorType: PortalActorType;
  actorId: string;
  institutionId: string | null;
  expiresAt: number;
}

const COOKIE_NAMES: Record<PortalActorType, string> = {
  issuer_admin: 'mdl_issuer_sid',
  trainee: 'mdl_trainee_sid',
  mock_admin: 'mdl_admin_sid',
};

@Injectable()
export class PortalAuthService {
  constructor(private readonly dbService: DatabaseService) {}

  createSession(
    res: Response,
    actorType: PortalActorType,
    actorId: string,
    institutionId?: string | null,
    ttlSeconds = 8 * 60 * 60,
  ): PortalSession {
    const config = getAppConfig();
    const id = crypto.randomUUID();
    const nowEpoch = Math.floor(Date.now() / 1000);
    const expiresAt = nowEpoch + ttlSeconds;
    const createdAt = new Date().toISOString();

    this.dbService.db
      .prepare(
        `INSERT INTO portal_sessions (id, actor_type, actor_id, institution_id, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, actorType, actorId, institutionId || null, expiresAt, createdAt);

    const signed = signSessionValue(id, config.sessionSecret);
    res.cookie(COOKIE_NAMES[actorType], signed, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      maxAge: ttlSeconds * 1000,
      path: '/',
    });

    return {
      id,
      actorType,
      actorId,
      institutionId: institutionId || null,
      expiresAt,
    };
  }

  getSession(req: Request, actorType: PortalActorType): PortalSession | null {
    const config = getAppConfig();
    const rawCookie = req.cookies?.[COOKIE_NAMES[actorType]];
    const sessionId = verifySignedSessionValue(rawCookie, config.sessionSecret);
    if (!sessionId) {
      return null;
    }

    const row = this.dbService.db
      .prepare(`SELECT * FROM portal_sessions WHERE id = ? AND actor_type = ?`)
      .get(sessionId, actorType);

    if (!row) {
      return null;
    }

    const nowEpoch = Math.floor(Date.now() / 1000);
    if (Number(row.expires_at) <= nowEpoch) {
      this.dbService.db
        .prepare('DELETE FROM portal_sessions WHERE id = ?')
        .run(sessionId);
      return null;
    }

    return {
      id: row.id,
      actorType: row.actor_type as PortalActorType,
      actorId: row.actor_id,
      institutionId: row.institution_id || null,
      expiresAt: Number(row.expires_at),
    };
  }

  destroySession(
    req: Request,
    res: Response,
    actorType: PortalActorType,
  ): void {
    const config = getAppConfig();
    const rawCookie = req.cookies?.[COOKIE_NAMES[actorType]];
    const sessionId = verifySignedSessionValue(rawCookie, config.sessionSecret);
    if (sessionId) {
      this.dbService.db
        .prepare('DELETE FROM portal_sessions WHERE id = ?')
        .run(sessionId);
    }
    res.clearCookie(COOKIE_NAMES[actorType], { path: '/' });
  }
}
