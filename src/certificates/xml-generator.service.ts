import { Injectable, UnprocessableEntityException } from '@nestjs/common';

export interface SubjectEntry {
  name: string;
  code: string;
  marksTheory?: string | number;
  marksMaxTheory?: string | number;
  marksPractical?: string | number;
  marksMaxPractical?: string | number;
  marksTotal?: string | number;
  marksMax?: string | number;
  gp?: string;
  gpMax?: string;
  grade?: string;
}

export interface AcademicXmlInput {
  certificateId: string;
  documentUri: string;
  certificateType: string;
  qualification: string;
  course: string;
  issueDate: string;
  status: 'ISSUED' | 'REVOKED' | 'SUSPENDED' | string;
  institutionName: string;
  issuerId: string;
  orgId?: string;
  institutionType?: string;
  institutionAddress?: string;
  studentId: string;
  studentName: string;
  studentDob?: string | null;
  studentGender?: string | null;
  studentEmail?: string | null;
  studentPhone?: string | null;
  examinationName?: string | null;
  examinationMonth?: string | null;
  examinationYear?: string | null;
  result?: string | null;
  marksTotal?: string | null;
  marksMax?: string | null;
  percentage?: string | null;
  cgpa?: string | null;
  cgpaMax?: string | null;
  grade?: string | null;
  subjects?: SubjectEntry[];
  updatedAt?: string;
}

@Injectable()
export class XmlGeneratorService {
  private escapeXmlAttr(value: string | number | undefined | null): string {
    if (value === undefined || value === null) {
      return '';
    }
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  private mapStatusCode(status: string): string {
    switch ((status || '').toUpperCase()) {
      case 'ISSUED':
      case 'A':
        return 'A';
      case 'REVOKED':
      case 'R':
        return 'R';
      case 'SUSPENDED':
      case 'S':
        return 'S';
      default:
        return 'A';
    }
  }

  private extractNumericCertificateNumber(certificateId: string): string {
    const digits = certificateId.replace(/\D/g, '');
    return digits || '100001';
  }

  private mapOrgType(institutionType?: string): string {
    const t = (institutionType || '').toLowerCase();
    if (t.includes('government')) {
      return 'SG';
    }
    if (t.includes('university') || t.includes('college')) {
      return 'ED';
    }
    return 'TR';
  }

  validateRequiredFields(input: AcademicXmlInput): void {
    const missing: string[] = [];
    if (!input.certificateId?.trim()) missing.push('certificateId');
    if (!input.certificateType?.trim()) missing.push('certificateType');
    if (!input.qualification?.trim()) missing.push('qualification');
    if (!input.issueDate?.trim()) missing.push('issueDate');
    if (!input.institutionName?.trim()) missing.push('institutionName');
    if (!input.issuerId?.trim()) missing.push('issuerId');
    if (!input.studentName?.trim()) missing.push('studentName');
    if (!input.studentId?.trim()) missing.push('studentId');
    if (!input.result?.trim()) missing.push('result');

    if (missing.length > 0) {
      throw new UnprocessableEntityException({
        error: 'invalid_certificate_data',
        error_description: `Cannot generate AcademicCertificate XML; missing required fields: ${missing.join(
          ', ',
        )}`,
      });
    }
  }

  generateAcademicCertificateXml(input: AcademicXmlInput): string {
    this.validateRequiredFields(input);

    const certNumber = this.extractNumericCertificateNumber(
      input.certificateId,
    );
    const certStatus = this.mapStatusCode(input.status);
    const orgType = this.mapOrgType(input.institutionType);
    const subjects =
      input.subjects && input.subjects.length > 0
        ? input.subjects
        : [
            {
              name: input.course || input.qualification,
              code: input.certificateType,
              marksTheory: input.marksTotal || '0',
              marksMaxTheory: input.marksMax || '100',
              marksPractical: '0',
              marksMaxPractical: '0',
              marksTotal: input.marksTotal || '0',
              marksMax: input.marksMax || '100',
              gp: input.cgpa || '',
              gpMax: input.cgpaMax || '',
              grade: input.grade || 'A',
            },
          ];

    const subjectsXml = subjects
      .map(
        (s) =>
          `        <Subject name="${this.escapeXmlAttr(
            s.name,
          )}" code="${this.escapeXmlAttr(
            s.code,
          )}" marksTheory="${this.escapeXmlAttr(
            s.marksTheory ?? '',
          )}" marksMaxTheory="${this.escapeXmlAttr(
            s.marksMaxTheory ?? '',
          )}" marksPractical="${this.escapeXmlAttr(
            s.marksPractical ?? '',
          )}" marksMaxPractical="${this.escapeXmlAttr(
            s.marksMaxPractical ?? '',
          )}" marksTotal="${this.escapeXmlAttr(
            s.marksTotal ?? '',
          )}" marksMax="${this.escapeXmlAttr(
            s.marksMax ?? '',
          )}" gp="${this.escapeXmlAttr(
            s.gp ?? '',
          )}" gpMax="${this.escapeXmlAttr(
            s.gpMax ?? '',
          )}" grade="${this.escapeXmlAttr(s.grade ?? '')}"/>`,
      )
      .join('\n');

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      `<!-- Simulated Mock DigiLocker Academic Certificate XML (Non-official prototype) -->`,
      `<Certificate language="99" name="${this.escapeXmlAttr(
        input.qualification,
      )}" type="${this.escapeXmlAttr(
        input.certificateType,
      )}" number="${this.escapeXmlAttr(
        certNumber,
      )}" certificateId="${this.escapeXmlAttr(
        input.certificateId,
      )}" documentUri="${this.escapeXmlAttr(
        input.documentUri,
      )}" issuedAt="${this.escapeXmlAttr(
        input.institutionName,
      )}" issueDate="${this.escapeXmlAttr(
        input.issueDate,
      )}" validFromDate="${this.escapeXmlAttr(
        input.issueDate,
      )}" status="${this.escapeXmlAttr(certStatus)}">`,
      '  <IssuedBy>',
      `    <Organization name="${this.escapeXmlAttr(
        input.institutionName,
      )}" code="${this.escapeXmlAttr(
        input.issuerId,
      )}" tin="" uid="${this.escapeXmlAttr(
        input.orgId || input.issuerId,
      )}" type="${this.escapeXmlAttr(orgType)}">`,
      `      <Address type="official" line1="${this.escapeXmlAttr(
        input.institutionAddress || '',
      )}" line2="" house="" landmark="" locality="" vtc="" district="" pin="" state="" country="IN"/>`,
      '    </Organization>',
      '  </IssuedBy>',
      '  <IssuedTo>',
      `    <Person uid="${this.escapeXmlAttr(
        input.studentId,
      )}" title="" name="${this.escapeXmlAttr(
        input.studentName,
      )}" dob="${this.escapeXmlAttr(
        input.studentDob || '',
      )}" swd="" swdIndicator="" motherName="" gender="${this.escapeXmlAttr(
        input.studentGender || '',
      )}" maritalStatus="" disabilityStatus="" category="" religion="" phone="${this.escapeXmlAttr(
        input.studentPhone || '',
      )}" email="${this.escapeXmlAttr(input.studentEmail || '')}">`,
      '      <Address type="permanent" line1="" line2="" house="" landmark="" locality="" vtc="" district="" pin="" state="" country="IN"/>',
      '      <Photo format="JPG"/>',
      '    </Person>',
      '  </IssuedTo>',
      '  <CertificateData>',
      `    <School name="${this.escapeXmlAttr(
        input.institutionName,
      )}" code="${this.escapeXmlAttr(input.issuerId)}"/>`,
      `    <Examination name="${this.escapeXmlAttr(
        input.examinationName || input.course,
      )}" month="${this.escapeXmlAttr(
        input.examinationMonth || 'MAY',
      )}" year="${this.escapeXmlAttr(
        input.examinationYear || input.issueDate.slice(0, 4),
      )}"/>`,
      `    <Performance result="${this.escapeXmlAttr(
        input.result,
      )}" marksTotal="${this.escapeXmlAttr(
        input.marksTotal || '',
      )}" marksMax="${this.escapeXmlAttr(
        input.marksMax || '',
      )}" percentage="${this.escapeXmlAttr(
        input.percentage || '',
      )}" cgpa="${this.escapeXmlAttr(
        input.cgpa || '',
      )}" cgpaMax="${this.escapeXmlAttr(
        input.cgpaMax || '',
      )}" grade="${this.escapeXmlAttr(
        input.grade || '',
      )}" resultDate="${this.escapeXmlAttr(
        input.issueDate,
      )}" updateDate="${this.escapeXmlAttr(
        input.updatedAt || input.issueDate,
      )}">`,
      '      <Subjects>',
      subjectsXml,
      '      </Subjects>',
      '    </Performance>',
      '  </CertificateData>',
      '</Certificate>',
    ].join('\n');
  }
}
