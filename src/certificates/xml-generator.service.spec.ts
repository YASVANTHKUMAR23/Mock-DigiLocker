import { UnprocessableEntityException } from '@nestjs/common';
import { XMLParser } from 'fast-xml-parser';
import { XmlGeneratorService } from './xml-generator.service';

describe('XmlGeneratorService', () => {
  let service: XmlGeneratorService;
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });

  beforeEach(() => {
    service = new XmlGeneratorService();
  });

  it('generates valid AcademicCertificateSchema-compliant XML from issuer record data', () => {
    const xml = service.generateAcademicCertificateXml({
      certificateId: 'CERT-ISS001-2025-0001',
      documentUri: 'in.edu.demouniv-DEGREE-CERT-ISS001-2025-0001',
      certificateType: 'DEGREE',
      qualification: 'Bachelor of Technology',
      course: 'Computer Science',
      issueDate: '2025-05-20',
      status: 'ISSUED',
      institutionName: 'Demo University (Simulated)',
      issuerId: 'ISS-001',
      orgId: 'in.edu.demouniv',
      institutionType: 'University',
      institutionAddress: 'Sector 10, New Delhi',
      studentId: 'DU-2021-101',
      studentName: 'Aarav Sharma',
      studentDob: '15-05-2001',
      studentGender: 'M',
      studentEmail: 'aarav@demo.local',
      examinationName: 'Final Year Examination',
      examinationMonth: 'MAY',
      examinationYear: '2025',
      result: 'PASS',
      marksTotal: '875',
      marksMax: '1000',
      percentage: '87.5',
      cgpa: '8.92',
      cgpaMax: '10.0',
      grade: 'A+',
      subjects: [
        {
          name: 'Distributed Systems',
          code: 'CS401',
          marksTheory: 78,
          marksMaxTheory: 80,
          marksPractical: 18,
          marksMaxPractical: 20,
          marksTotal: 96,
          marksMax: 100,
          gp: '9.6',
          gpMax: '10.0',
          grade: 'A+',
        },
      ],
    });

    const parsed = parser.parse(xml);
    expect(parsed.Certificate).toBeDefined();
    expect(parsed.Certificate['@_name']).toBe('Bachelor of Technology');
    expect(parsed.Certificate['@_type']).toBe('DEGREE');
    expect(parsed.Certificate['@_status']).toBe('A');
    expect(parsed.Certificate['@_certificateId']).toBe('CERT-ISS001-2025-0001');
    expect(parsed.Certificate.IssuedBy.Organization['@_name']).toBe(
      'Demo University (Simulated)',
    );
    expect(parsed.Certificate.IssuedBy.Organization['@_code']).toBe('ISS-001');
    expect(parsed.Certificate.IssuedTo.Person['@_name']).toBe('Aarav Sharma');
    expect(parsed.Certificate.IssuedTo.Person['@_dob']).toBe('15-05-2001');
    expect(parsed.Certificate.CertificateData.Examination['@_year']).toBe(
      '2025',
    );
    expect(parsed.Certificate.CertificateData.Performance['@_result']).toBe(
      'PASS',
    );
    expect(parsed.Certificate.CertificateData.Performance['@_cgpa']).toBe(
      '8.92',
    );
    expect(
      parsed.Certificate.CertificateData.Performance.Subjects.Subject['@_code'],
    ).toBe('CS401');
  });

  it('reflects REVOKED status as status="R" in generated XML', () => {
    const xml = service.generateAcademicCertificateXml({
      certificateId: 'CERT-ISS004-2025-0005',
      documentUri: 'in.gov.demodept-SSCER-CERT-ISS004-2025-0005',
      certificateType: 'SSCER',
      qualification: 'Vocational Certificate',
      course: 'Digital Systems',
      issueDate: '2025-03-12',
      status: 'REVOKED',
      institutionName: 'Demo Government Department (Simulated)',
      issuerId: 'ISS-004',
      studentId: 'GOV-412',
      studentName: 'Sneha Kulkarni',
      result: 'PASS',
    });

    const parsed = parser.parse(xml);
    expect(parsed.Certificate['@_status']).toBe('R');
  });

  it('rejects missing required fields with UnprocessableEntityException', () => {
    expect(() =>
      service.generateAcademicCertificateXml({
        certificateId: '',
        documentUri: 'uri',
        certificateType: 'DEGREE',
        qualification: '',
        course: 'CS',
        issueDate: '2025-01-01',
        status: 'ISSUED',
        institutionName: 'Demo Univ',
        issuerId: 'ISS-001',
        studentId: 'S1',
        studentName: '',
        result: '',
      }),
    ).toThrow(UnprocessableEntityException);
  });
});
