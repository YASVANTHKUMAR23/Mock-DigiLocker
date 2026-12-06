import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { DatabaseService } from '../database/database.service';

export interface AuditLogInput {
  actorType:
    | 'trainee'
    | 'issuer_admin'
    | 'mock_admin'
    | 'oidc_client'
    | 'system';
  actorId: string;
  action: string;
  resourceType?: string;
  resourceId?: string;
  details?: Record<string, any>;
}

export interface AuditLogRecord {
  id: string;
  actorType: string;
  actorId: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  details: Record<string, any> | null;
  timestamp: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly dbService: DatabaseService) {}

  log(input: AuditLogInput): void {
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    this.dbService.db
      .prepare(
        `INSERT INTO mock_audit_logs (id, actor_type, actor_id, action, resource_type, resource_id, details_json, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.actorType,
        input.actorId,
        input.action,
        input.resourceType || null,
        input.resourceId || null,
        input.details ? JSON.stringify(input.details) : null,
        timestamp,
      );
  }

  listRecent(limit = 50): AuditLogRecord[] {
    const rows = this.dbService.db
      .prepare(
        `SELECT id, actor_type, actor_id, action, resource_type, resource_id, details_json, timestamp
         FROM mock_audit_logs
         ORDER BY timestamp DESC
         LIMIT ?`,
      )
      .all(limit);

    return rows.map((r) => ({
      id: r.id,
      actorType: r.actor_type,
      actorId: r.actor_id,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      details: r.details_json ? JSON.parse(r.details_json) : null,
      timestamp: r.timestamp,
    }));
  }
}
