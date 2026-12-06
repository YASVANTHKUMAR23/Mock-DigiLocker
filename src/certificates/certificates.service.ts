import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { DatabaseService } from '../database/database.service';
import { StorageService } from '../storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { UsersService } from '../users/users.service';
import { SubjectEntry, XmlGeneratorService } from './xml-generator.service';

export type CertificateStatus = 'ISSUED' | 'REVOKED' | 'SUSPENDED';

export interface IssueCertificateInput {
  certificateId?: string;
  documentUri?: string;
  institutionId: string;
  traineeId: string;
  studentName: string;
  studentId: string;
  studentDob?: string;
  qualification: string;
  course: string;
  certificateType: string;
  examinationName?: string;
  examinationMonth?: string;
  examinationYear?: string;
  issueDate: string;
  result: string;
  marksTotal?: string;
  marksMax?: string;
  percentage?: string;
  cgpa?: string;
  cgpaMax?: string;
  grade?: string;
  subjects?: SubjectEntry[];
  status?: CertificateStatus;
  statusReason?: string;
  scenarioTag?: string;
  skipIssuerRecord?: boolean;
  actorId?: string;
}

export interface IssuedCertificateView {
  id: string;
  certificateId: string;
  documentId: string;
  documentUri: string;
  institutionId: string;
  issuerId: string;
  orgId: string;
  institutionName: string;
  institutionType: string;
  traineeId: string;
  studentName: string;
  studentId: string;
  studentDob: string | null;
  qualification: string;
  course: string;
  certificateType: string;
  examinationName: string | null;
  examinationMonth: string | null;
  examinationYear: string | null;
  issueDate: string;
  result: string | null;
  marksTotal: string | null;
  marksMax: string | null;
  percentage: string | null;
  cgpa: string | null;
  cgpaMax: string | null;
  grade: string | null;
  subjects: SubjectEntry[];
  status: CertificateStatus;
  statusReason: string | null;
  revokedAt: string | null;
  statusUpdatedAt: string;
  fileSize: number;
  mimeType: string;
  sha256Hash: string;
  originalFilename: string;
  scenarioTag: string | null;
  hasIssuerRecord: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedDocumentView {
  id: string;
  documentUri: string;
  ownerId: string;
  documentType: string;
  description: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  sha256Hash: string;
  uploadDate: string;
}

export interface IssuedDocumentFilters {
  issuerId?: string;
  doctype?: string;
  status?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

@Injectable()
export class CertificatesService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly usersService: UsersService,
    private readonly xmlGenerator: XmlGeneratorService,
  ) {}

  private mapIssuedRow(row: Record<string, any>): IssuedCertificateView {
    return {
      id: row.id,
      certificateId: row.certificate_id,
      documentId: row.document_id,
      documentUri: row.document_uri,
      institutionId: row.institution_id,
      issuerId: row.issuer_id,
      orgId: row.org_id || row.issuer_id,
      institutionName: row.institution_name,
      institutionType: row.institution_type || 'Institution',
      traineeId: row.trainee_id,
      studentName: row.student_name,
      studentId: row.student_id,
      studentDob: row.student_dob || null,
      qualification: row.qualification,
      course: row.course,
      certificateType: row.certificate_type,
      examinationName: row.examination_name || null,
      examinationMonth: row.examination_month || null,
      examinationYear: row.examination_year || null,
      issueDate: row.issue_date,
      result: row.result || null,
      marksTotal: row.marks_total || null,
      marksMax: row.marks_max || null,
      percentage: row.percentage || null,
      cgpa: row.cgpa || null,
      cgpaMax: row.cgpa_max || null,
      grade: row.grade || null,
      subjects: row.subjects_json ? JSON.parse(row.subjects_json) : [],
      status: row.status as CertificateStatus,
      statusReason: row.status_reason || null,
      revokedAt: row.revoked_at || null,
      statusUpdatedAt: row.status_updated_at,
      fileSize: Number(row.file_size || 0),
      mimeType: row.mime_type || 'application/pdf',
      sha256Hash: row.sha256_hash || '',
      originalFilename: row.original_filename || `${row.certificate_id}.pdf`,
      scenarioTag: row.scenario_tag || null,
      hasIssuerRecord: Boolean(row.has_issuer_record),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  issueCertificate(
    input: IssueCertificateInput,
    fileBuffer: Buffer,
    originalFilename: string,
    mimeType: string,
  ): IssuedCertificateView {
    const trainee = this.usersService.findById(input.traineeId);
    if (!trainee || trainee.role !== 'trainee') {
      throw new NotFoundException(
        'Target trainee DigiLocker account not found',
      );
    }
    if (trainee.status !== 'ACTIVE') {
      throw new BadRequestException('Target trainee account is suspended');
    }

    const institution = this.dbService.db
      .prepare('SELECT * FROM mock_institutions WHERE id = ?')
      .get(input.institutionId);
    if (!institution) {
      throw new NotFoundException('Institution not found');
    }

    const now = new Date().toISOString();
    const certType = (input.certificateType || 'DEGREE')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10);
    const shortRand = crypto.randomBytes(3).toString('hex').toUpperCase();
    const year = (input.issueDate || now).slice(0, 4);
    const certificateId =
      input.certificateId ||
      `CERT-${institution.issuer_id.replace(
        /[^A-Z0-9]/gi,
        '',
      )}-${year}-${shortRand}`;
    const documentUri =
      input.documentUri || `${institution.org_id}-${certType}-${certificateId}`;

    const stored = this.storageService.saveBuffer(
      'issued',
      fileBuffer,
      originalFilename || `${certificateId}.pdf`,
      mimeType || 'application/pdf',
    );

    const docId = crypto.randomUUID();
    const certRowId = crypto.randomUUID();
    const status: CertificateStatus = input.status || 'ISSUED';
    const revokedAt = status === 'REVOKED' ? now : null;

    const originalRecordSnapshot = {
      certificateId,
      documentUri,
      institutionId: institution.id,
      issuerId: institution.issuer_id,
      orgId: institution.org_id,
      institutionName: institution.name,
      institutionType: institution.institution_type,
      institutionAddress: institution.address,
      traineeId: trainee.id,
      studentName: input.studentName.trim(),
      studentId: input.studentId.trim(),
      studentDob: input.studentDob || trainee.dob || null,
      studentGender: trainee.gender || 'M',
      studentEmail: trainee.email,
      studentPhone: trainee.phone,
      qualification: input.qualification.trim(),
      course: input.course.trim(),
      certificateType: certType,
      examinationName: input.examinationName?.trim() || input.course.trim(),
      examinationMonth: input.examinationMonth?.trim() || 'MAY',
      examinationYear: input.examinationYear?.trim() || year,
      issueDate: input.issueDate,
      result: input.result.trim(),
      marksTotal: input.marksTotal || '',
      marksMax: input.marksMax || '',
      percentage: input.percentage || '',
      cgpa: input.cgpa || '',
      cgpaMax: input.cgpaMax || '10.0',
      grade: input.grade || '',
      subjects: input.subjects || [],
      initialStatus: status,
      issuedAt: now,
    };

    const insertAll = () => {
      this.dbService.db
        .prepare(
          `INSERT INTO mock_documents (
             id, document_uri, category, owner_id, file_key, original_filename,
             mime_type, file_size, sha256_hash, document_type, description, metadata_json, upload_date
           ) VALUES (?, ?, 'ISSUED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          docId,
          documentUri,
          trainee.id,
          stored.fileKey,
          stored.originalFilename,
          stored.mimeType,
          stored.fileSize,
          stored.sha256Hash,
          certType,
          input.qualification.trim(),
          JSON.stringify({
            certificateId,
            issuerId: institution.issuer_id,
            institutionName: institution.name,
          }),
          now,
        );

      this.dbService.db
        .prepare(
          `INSERT INTO issued_certificates (
             id, certificate_id, document_id, document_uri, institution_id, issuer_id,
             trainee_id, student_name, student_id, student_dob, institution_name,
             qualification, course, certificate_type, examination_name, examination_month,
             examination_year, issue_date, result, marks_total, marks_max, percentage,
             cgpa, cgpa_max, grade, subjects_json, original_record_json, status,
             status_reason, revoked_at, status_updated_at, original_file_ref, scenario_tag,
             created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          certRowId,
          certificateId,
          docId,
          documentUri,
          institution.id,
          institution.issuer_id,
          trainee.id,
          input.studentName.trim(),
          input.studentId.trim(),
          input.studentDob || trainee.dob || null,
          institution.name,
          input.qualification.trim(),
          input.course.trim(),
          certType,
          originalRecordSnapshot.examinationName,
          originalRecordSnapshot.examinationMonth,
          originalRecordSnapshot.examinationYear,
          input.issueDate,
          input.result.trim(),
          input.marksTotal || null,
          input.marksMax || null,
          input.percentage || null,
          input.cgpa || null,
          input.cgpaMax || null,
          input.grade || null,
          JSON.stringify(input.subjects || []),
          JSON.stringify(originalRecordSnapshot),
          status,
          input.statusReason || null,
          revokedAt,
          now,
          docId,
          input.scenarioTag || null,
          now,
          now,
        );

      if (!input.skipIssuerRecord) {
        this.dbService.db
          .prepare(
            `INSERT INTO issuer_records (
               id, certificate_id, document_uri, institution_id, issuer_id, trainee_id,
               student_name, student_id, student_dob, certificate_type, original_data_json,
               status, status_reason, revoked_at, issued_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            crypto.randomUUID(),
            certificateId,
            documentUri,
            institution.id,
            institution.issuer_id,
            trainee.id,
            input.studentName.trim(),
            input.studentId.trim(),
            input.studentDob || trainee.dob || null,
            certType,
            JSON.stringify(originalRecordSnapshot),
            status,
            input.statusReason || null,
            revokedAt,
            now,
            now,
          );
      }
    };

    this.dbService.db.exec('BEGIN');
    try {
      insertAll();
      this.dbService.db.exec('COMMIT');
    } catch (err) {
      this.dbService.db.exec('ROLLBACK');
      throw err;
    }

    this.auditService.log({
      actorType: input.actorId ? 'issuer_admin' : 'system',
      actorId: input.actorId || institution.issuer_id,
      action: 'CERTIFICATE_ISSUED',
      resourceType: 'issued_certificate',
      resourceId: certificateId,
      details: {
        documentUri,
        traineeId: trainee.id,
        issuerId: institution.issuer_id,
        status,
      },
    });

    return this.getCertificateById(certRowId)!;
  }

  getCertificateById(id: string): IssuedCertificateView | null {
    const row = this.dbService.db
      .prepare(
        `SELECT ic.*, d.file_size, d.mime_type, d.sha256_hash, d.original_filename,
                mi.org_id, mi.institution_type,
                CASE WHEN ir.id IS NOT NULL THEN 1 ELSE 0 END AS has_issuer_record
         FROM issued_certificates ic
         JOIN mock_documents d ON d.id = ic.document_id
         JOIN mock_institutions mi ON mi.id = ic.institution_id
         LEFT JOIN issuer_records ir ON ir.document_uri = ic.document_uri
         WHERE ic.id = ? OR ic.certificate_id = ?`,
      )
      .get(id, id);
    return row ? this.mapIssuedRow(row) : null;
  }

  listByInstitution(institutionId: string): IssuedCertificateView[] {
    const rows = this.dbService.db
      .prepare(
        `SELECT ic.*, d.file_size, d.mime_type, d.sha256_hash, d.original_filename,
                mi.org_id, mi.institution_type,
                CASE WHEN ir.id IS NOT NULL THEN 1 ELSE 0 END AS has_issuer_record
         FROM issued_certificates ic
         JOIN mock_documents d ON d.id = ic.document_id
         JOIN mock_institutions mi ON mi.id = ic.institution_id
         LEFT JOIN issuer_records ir ON ir.document_uri = ic.document_uri
         WHERE ic.institution_id = ?
         ORDER BY ic.created_at DESC`,
      )
      .all(institutionId);
    return rows.map((r) => this.mapIssuedRow(r));
  }

  updateCertificateStatus(
    certificateOrRowId: string,
    institutionId: string,
    status: CertificateStatus,
    reason: string | undefined,
    actorId: string,
  ): IssuedCertificateView {
    const cert = this.getCertificateById(certificateOrRowId);
    if (!cert || cert.institutionId !== institutionId) {
      throw new NotFoundException('Certificate not found for this institution');
    }

    const now = new Date().toISOString();
    const revokedAt = status === 'REVOKED' ? cert.revokedAt || now : null;

    this.dbService.db.exec('BEGIN');
    try {
      this.dbService.db
        .prepare(
          `UPDATE issued_certificates
           SET status = ?, status_reason = ?, revoked_at = ?, status_updated_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(status, reason || null, revokedAt, now, now, cert.id);

      this.dbService.db
        .prepare(
          `UPDATE issuer_records
           SET status = ?, status_reason = ?, revoked_at = ?, updated_at = ?
           WHERE document_uri = ?`,
        )
        .run(status, reason || null, revokedAt, now, cert.documentUri);

      this.dbService.db.exec('COMMIT');
    } catch (err) {
      this.dbService.db.exec('ROLLBACK');
      throw err;
    }

    this.auditService.log({
      actorType: 'issuer_admin',
      actorId,
      action:
        status === 'REVOKED'
          ? 'CERTIFICATE_REVOKED'
          : 'CERTIFICATE_STATUS_UPDATED',
      resourceType: 'issued_certificate',
      resourceId: cert.certificateId,
      details: {
        documentUri: cert.documentUri,
        previousStatus: cert.status,
        newStatus: status,
        reason: reason || null,
      },
    });

    return this.getCertificateById(cert.id)!;
  }

  uploadPersonalDocument(
    ownerId: string,
    documentType: string,
    description: string,
    fileBuffer: Buffer,
    originalFilename: string,
    mimeType: string,
  ): UploadedDocumentView {
    const user = this.usersService.findById(ownerId);
    if (!user || user.status !== 'ACTIVE') {
      throw new NotFoundException('User account not found');
    }

    const stored = this.storageService.saveBuffer(
      'uploaded',
      fileBuffer,
      originalFilename,
      mimeType,
    );

    const id = crypto.randomUUID();
    const documentUri = `uploaded-${ownerId.slice(0, 8)}-${crypto
      .randomUUID()
      .slice(0, 8)}`;
    const uploadDate = new Date().toISOString();
    const cleanType = (documentType || 'PERSONAL').trim().slice(0, 40);
    const cleanDesc = (description || stored.originalFilename)
      .trim()
      .slice(0, 200);

    this.dbService.db
      .prepare(
        `INSERT INTO mock_documents (
           id, document_uri, category, owner_id, file_key, original_filename,
           mime_type, file_size, sha256_hash, document_type, description, metadata_json, upload_date
         ) VALUES (?, ?, 'UPLOADED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        documentUri,
        ownerId,
        stored.fileKey,
        stored.originalFilename,
        stored.mimeType,
        stored.fileSize,
        stored.sha256Hash,
        cleanType,
        cleanDesc,
        JSON.stringify({ source: 'user_upload', verifiedByIssuer: false }),
        uploadDate,
      );

    this.auditService.log({
      actorType: 'trainee',
      actorId: ownerId,
      action: 'PERSONAL_DOCUMENT_UPLOADED',
      resourceType: 'uploaded_document',
      resourceId: documentUri,
      details: { filename: stored.originalFilename, documentType: cleanType },
    });

    return {
      id,
      documentUri,
      ownerId,
      documentType: cleanType,
      description: cleanDesc,
      originalFilename: stored.originalFilename,
      mimeType: stored.mimeType,
      fileSize: stored.fileSize,
      sha256Hash: stored.sha256Hash,
      uploadDate,
    };
  }

  listUploadedDocumentsForUser(ownerId: string): UploadedDocumentView[] {
    const rows = this.dbService.db
      .prepare(
        `SELECT * FROM mock_documents
         WHERE owner_id = ? AND category = 'UPLOADED'
         ORDER BY upload_date DESC`,
      )
      .all(ownerId);

    return rows.map((r) => ({
      id: r.id,
      documentUri: r.document_uri,
      ownerId: r.owner_id,
      documentType: r.document_type,
      description: r.description,
      originalFilename: r.original_filename,
      mimeType: r.mime_type,
      fileSize: Number(r.file_size),
      sha256Hash: r.sha256_hash,
      uploadDate: r.upload_date,
    }));
  }

  listIssuedDocumentsForUser(
    userId: string,
    filters: IssuedDocumentFilters = {},
  ): {
    items: IssuedCertificateView[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  } {
    const conditions: string[] = ['ic.trainee_id = ?', "d.category = 'ISSUED'"];
    const params: unknown[] = [userId];

    if (filters.issuerId) {
      conditions.push('(ic.issuer_id = ? OR mi.org_id = ?)');
      params.push(filters.issuerId, filters.issuerId);
    }
    if (filters.doctype) {
      conditions.push('UPPER(ic.certificate_type) = UPPER(?)');
      params.push(filters.doctype);
    }
    if (filters.status) {
      conditions.push('UPPER(ic.status) = UPPER(?)');
      params.push(filters.status);
    }
    if (filters.fromDate) {
      conditions.push('ic.issue_date >= ?');
      params.push(filters.fromDate);
    }
    if (filters.toDate) {
      conditions.push('ic.issue_date <= ?');
      params.push(filters.toDate);
    }
    if (filters.search) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(
        '(ic.qualification LIKE ? OR ic.course LIKE ? OR ic.certificate_id LIKE ? OR ic.document_uri LIKE ? OR ic.institution_name LIKE ?)',
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.join(' AND ');
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const offset = (page - 1) * limit;

    const countRow = this.dbService.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM issued_certificates ic
         JOIN mock_documents d ON d.id = ic.document_id
         JOIN mock_institutions mi ON mi.id = ic.institution_id
         WHERE ${whereClause}`,
      )
      .get(...params);

    const total = Number(countRow?.cnt || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const rows = this.dbService.db
      .prepare(
        `SELECT ic.*, d.file_size, d.mime_type, d.sha256_hash, d.original_filename,
                mi.org_id, mi.institution_type,
                CASE WHEN ir.id IS NOT NULL THEN 1 ELSE 0 END AS has_issuer_record
         FROM issued_certificates ic
         JOIN mock_documents d ON d.id = ic.document_id
         JOIN mock_institutions mi ON mi.id = ic.institution_id
         LEFT JOIN issuer_records ir ON ir.document_uri = ic.document_uri
         WHERE ${whereClause}
         ORDER BY ic.issue_date DESC, ic.created_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);

    return {
      items: rows.map((r) => this.mapIssuedRow(r)),
      total,
      page,
      limit,
      totalPages,
    };
  }

  getDocumentForPortalUser(documentOrUri: string, userId: string) {
    const docRow = this.dbService.db
      .prepare(
        `SELECT * FROM mock_documents WHERE (id = ? OR document_uri = ?) AND owner_id = ?`,
      )
      .get(documentOrUri, documentOrUri, userId);

    if (!docRow) {
      throw new NotFoundException('Document not found in your DigiLocker');
    }

    let issued: IssuedCertificateView | null = null;
    if (docRow.category === 'ISSUED') {
      const certRow = this.dbService.db
        .prepare(
          `SELECT ic.*, d.file_size, d.mime_type, d.sha256_hash, d.original_filename,
                  mi.org_id, mi.institution_type,
                  CASE WHEN ir.id IS NOT NULL THEN 1 ELSE 0 END AS has_issuer_record
           FROM issued_certificates ic
           JOIN mock_documents d ON d.id = ic.document_id
           JOIN mock_institutions mi ON mi.id = ic.institution_id
           LEFT JOIN issuer_records ir ON ir.document_uri = ic.document_uri
           WHERE ic.document_id = ?`,
        )
        .get(docRow.id);
      issued = certRow ? this.mapIssuedRow(certRow) : null;
    }

    return {
      document: {
        id: docRow.id,
        documentUri: docRow.document_uri,
        category: docRow.category as 'ISSUED' | 'UPLOADED',
        ownerId: docRow.owner_id,
        originalFilename: docRow.original_filename,
        mimeType: docRow.mime_type,
        fileSize: Number(docRow.file_size),
        sha256Hash: docRow.sha256_hash,
        documentType: docRow.document_type,
        description: docRow.description,
        uploadDate: docRow.upload_date,
      },
      issued,
      fileKey: docRow.file_key as string,
    };
  }

  readDocumentFileBuffer(fileKey: string): Buffer {
    return this.storageService.readBuffer(fileKey);
  }

  getIssuedPdfForAuthorizedRequester(
    uri: string,
    accountId: string,
  ): {
    buffer: Buffer;
    mimeType: string;
    filename: string;
    certificate: IssuedCertificateView | null;
  } {
    const docRow = this.dbService.db
      .prepare('SELECT * FROM mock_documents WHERE document_uri = ?')
      .get(uri);

    if (!docRow) {
      throw new NotFoundException({
        error: 'invalid_uri',
        error_description: 'No file found for given URI',
      });
    }

    if (docRow.category !== 'ISSUED') {
      throw new ForbiddenException({
        error: 'access_denied',
        error_description:
          'Personal uploaded documents cannot be accessed through issued-document scope',
      });
    }

    if (docRow.owner_id !== accountId) {
      throw new ForbiddenException({
        error: 'access_denied',
        error_description: 'You are not authorized to access this document',
      });
    }

    const buffer = this.storageService.readBuffer(docRow.file_key);
    const certRow = this.dbService.db
      .prepare(
        `SELECT ic.*, d.file_size, d.mime_type, d.sha256_hash, d.original_filename,
                mi.org_id, mi.institution_type,
                CASE WHEN ir.id IS NOT NULL THEN 1 ELSE 0 END AS has_issuer_record
         FROM issued_certificates ic
         JOIN mock_documents d ON d.id = ic.document_id
         JOIN mock_institutions mi ON mi.id = ic.institution_id
         LEFT JOIN issuer_records ir ON ir.document_uri = ic.document_uri
         WHERE ic.document_id = ?`,
      )
      .get(docRow.id);

    return {
      buffer,
      mimeType: docRow.mime_type,
      filename: docRow.original_filename,
      certificate: certRow ? this.mapIssuedRow(certRow) : null,
    };
  }

  generateXmlFromIssuerRecord(uri: string): {
    xml: string;
    certificateId: string;
    status: string;
  } {
    const recordRow = this.dbService.db
      .prepare('SELECT * FROM issuer_records WHERE document_uri = ?')
      .get(uri);

    if (!recordRow) {
      throw new NotFoundException({
        error: 'issuer_record_not_found',
        error_description: 'No independent issuer record found for given URI',
      });
    }

    const original = JSON.parse(recordRow.original_data_json as string);
    const xml = this.xmlGenerator.generateAcademicCertificateXml({
      certificateId: recordRow.certificate_id,
      documentUri: recordRow.document_uri,
      certificateType: original.certificateType || recordRow.certificate_type,
      qualification: original.qualification,
      course: original.course,
      issueDate: original.issueDate,
      status: recordRow.status,
      institutionName: original.institutionName,
      issuerId: recordRow.issuer_id,
      orgId: original.orgId,
      institutionType: original.institutionType,
      institutionAddress: original.institutionAddress,
      studentId: original.studentId,
      studentName: original.studentName,
      studentDob: original.studentDob,
      studentGender: original.studentGender,
      studentEmail: original.studentEmail,
      studentPhone: original.studentPhone,
      examinationName: original.examinationName,
      examinationMonth: original.examinationMonth,
      examinationYear: original.examinationYear,
      result: original.result,
      marksTotal: original.marksTotal,
      marksMax: original.marksMax,
      percentage: original.percentage,
      cgpa: original.cgpa,
      cgpaMax: original.cgpaMax,
      grade: original.grade,
      subjects: original.subjects,
      updatedAt: recordRow.updated_at,
    });

    return {
      xml,
      certificateId: recordRow.certificate_id,
      status: recordRow.status,
    };
  }

  getIssuedXmlForAuthorizedRequester(
    uri: string,
    accountId: string,
  ): { xml: string; certificateId: string; status: string } {
    const docRow = this.dbService.db
      .prepare('SELECT * FROM mock_documents WHERE document_uri = ?')
      .get(uri);

    if (!docRow) {
      throw new NotFoundException({
        error: 'invalid_uri',
        error_description: 'No file found for given URI',
      });
    }

    if (docRow.category !== 'ISSUED') {
      throw new ForbiddenException({
        error: 'access_denied',
        error_description:
          'XML metadata is only available for institution-issued documents',
      });
    }

    if (docRow.owner_id !== accountId) {
      throw new ForbiddenException({
        error: 'access_denied',
        error_description: 'You are not authorized to access this document',
      });
    }

    return this.generateXmlFromIssuerRecord(uri);
  }

  findIssuerRecordForPullUri(params: {
    orgId?: string;
    docType?: string;
    digiLockerId?: string;
    fullName?: string;
    dob?: string;
    udf1?: string;
  }) {
    const conditions: string[] = [];
    const args: unknown[] = [];

    if (params.orgId) {
      conditions.push('(mi.org_id = ? OR ir.issuer_id = ?)');
      args.push(params.orgId, params.orgId);
    }
    if (params.docType) {
      conditions.push('UPPER(ir.certificate_type) = UPPER(?)');
      args.push(params.docType);
    }
    if (params.digiLockerId) {
      conditions.push('ir.trainee_id = ?');
      args.push(params.digiLockerId);
    }
    if (params.udf1) {
      conditions.push('(ir.certificate_id = ? OR ir.student_id = ?)');
      args.push(params.udf1, params.udf1);
    }

    if (conditions.length === 0) {
      return null;
    }

    const row = this.dbService.db
      .prepare(
        `SELECT ir.*, d.file_key
         FROM issuer_records ir
         JOIN mock_institutions mi ON mi.id = ir.institution_id
         LEFT JOIN mock_documents d ON d.document_uri = ir.document_uri
         WHERE ${conditions.join(' AND ')}
         ORDER BY ir.issued_at DESC
         LIMIT 1`,
      )
      .get(...args);

    if (!row) {
      return null;
    }

    if (
      params.fullName &&
      row.student_name.toLowerCase().trim() !==
        params.fullName.toLowerCase().trim()
    ) {
      return null;
    }

    return row;
  }

  findIssuerRecordForPullDoc(params: {
    uri: string;
    orgId?: string;
    digiLockerId?: string;
  }) {
    const conditions: string[] = ['ir.document_uri = ?'];
    const args: unknown[] = [params.uri];

    if (params.orgId) {
      conditions.push('(mi.org_id = ? OR ir.issuer_id = ?)');
      args.push(params.orgId, params.orgId);
    }
    if (params.digiLockerId) {
      conditions.push('ir.trainee_id = ?');
      args.push(params.digiLockerId);
    }

    return this.dbService.db
      .prepare(
        `SELECT ir.*, d.file_key
         FROM issuer_records ir
         JOIN mock_institutions mi ON mi.id = ir.institution_id
         LEFT JOIN mock_documents d ON d.document_uri = ir.document_uri
         WHERE ${conditions.join(' AND ')}
         LIMIT 1`,
      )
      .get(...args);
  }
}
