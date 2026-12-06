import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { getAppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { UsersService } from '../users/users.service';
import { InstitutionsService } from '../institutions/institutions.service';
import { CertificatesService } from '../certificates/certificates.service';
import { PdfGeneratorService } from '../certificates/pdf-generator.service';

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly dbService: DatabaseService,
    private readonly usersService: UsersService,
    private readonly institutionsService: InstitutionsService,
    private readonly certificatesService: CertificatesService,
    private readonly pdfGenerator: PdfGeneratorService,
  ) {}

  async onModuleInit() {
    const config = getAppConfig();
    if (!config.seedOnStart) {
      return;
    }
    await this.seedAll();
  }

  async seedAll(): Promise<void> {
    const config = getAppConfig();

    // 1. Mock Admin
    this.usersService.upsertSeedUser({
      id: '00000000-0000-4000-8000-000000000001',
      username: 'admin01',
      password: config.demoPasswords.mockAdmin,
      role: 'admin',
      name: 'Mock DigiLocker Admin',
      email: 'admin@mock-digilocker.local',
      dob: '01-01-1990',
      gender: 'M',
    });

    // 2. Demo Trainee Accounts (trainee01 .. trainee05)
    const trainees = [
      {
        id: '11111111-1111-4111-8111-000000000001',
        username: 'trainee01',
        name: 'Aarav Sharma',
        email: 'aarav.sharma@demo.local',
        phone: '+91-9000000001',
        dob: '15-05-2001',
        gender: 'M' as const,
      },
      {
        id: '11111111-1111-4111-8111-000000000002',
        username: 'trainee02',
        name: 'Priya Nair',
        email: 'priya.nair@demo.local',
        phone: '+91-9000000002',
        dob: '22-08-2000',
        gender: 'F' as const,
      },
      {
        id: '11111111-1111-4111-8111-000000000003',
        username: 'trainee03',
        name: 'Rohan Verma',
        email: 'rohan.verma@demo.local',
        phone: '+91-9000000003',
        dob: '10-11-2001',
        gender: 'M' as const,
      },
      {
        id: '11111111-1111-4111-8111-000000000004',
        username: 'trainee04',
        name: 'Sneha Kulkarni',
        email: 'sneha.kulkarni@demo.local',
        phone: '+91-9000000004',
        dob: '03-02-1999',
        gender: 'F' as const,
      },
      {
        id: '11111111-1111-4111-8111-000000000005',
        username: 'trainee05',
        name: 'Vikram Patel',
        email: 'vikram.patel@demo.local',
        phone: '+91-9000000005',
        dob: '19-07-2002',
        gender: 'M' as const,
      },
    ];

    for (const t of trainees) {
      this.usersService.upsertSeedUser({
        ...t,
        password: config.demoPasswords.trainee,
        role: 'trainee',
      });
    }

    // 3. Simulated Institutions + Issuer Administrators
    const instSeeds = [
      {
        id: '22222222-2222-4222-8222-000000000001',
        issuerId: 'ISS-001',
        orgId: 'in.edu.demouniv',
        name: 'Demo University (Simulated)',
        institutionType: 'University',
        address: 'Sector 10, Simulated Education Zone, New Delhi 110001',
        contactEmail: 'registrar@demouniv.local',
        contactPhone: '+91-11-20000001',
        adminUsername: 'issuer01',
        adminPassword: config.demoPasswords.issuerAdmin,
        adminName: 'Dr. Meera Iyer (Demo University)',
      },
      {
        id: '22222222-2222-4222-8222-000000000002',
        issuerId: 'ISS-002',
        orgId: 'in.org.demotrain',
        name: 'Demo Training Institute (Simulated)',
        institutionType: 'Training Institute',
        address: 'Plot 42, Skill Park, Bengaluru 560001',
        contactEmail: 'certs@demotrain.local',
        contactPhone: '+91-80-20000002',
        adminUsername: 'issuer02',
        adminPassword: config.demoPasswords.issuerAdmin,
        adminName: 'Rajesh Menon (Demo Training Institute)',
      },
      {
        id: '22222222-2222-4222-8222-000000000003',
        issuerId: 'ISS-003',
        orgId: 'in.edu.demotech',
        name: 'Demo Technical College (Simulated)',
        institutionType: 'Technical College',
        address: 'Tech Campus Road, Pune 411001',
        contactEmail: 'exam@demotech.local',
        contactPhone: '+91-20-20000003',
        adminUsername: 'issuer03',
        adminPassword: config.demoPasswords.issuerAdmin,
        adminName: 'Prof. Anita Deshmukh (Demo Tech College)',
      },
      {
        id: '22222222-2222-4222-8222-000000000004',
        issuerId: 'ISS-004',
        orgId: 'in.gov.demodept',
        name: 'Demo Government Department (Simulated)',
        institutionType: 'Government Department',
        address: 'Block C, Simulated Civic Secretariat, Hyderabad 500001',
        contactEmail: 'directorate@demogov.local',
        contactPhone: '+91-40-20000004',
        adminUsername: 'issuer04',
        adminPassword: config.demoPasswords.issuerAdmin,
        adminName: 'S. Venkat Rao (Demo Govt Dept)',
      },
    ];

    const instMap = new Map<
      string,
      { id: string; issuerId: string; orgId: string; name: string }
    >();
    for (const s of instSeeds) {
      const { institution } = this.institutionsService.upsertSeedInstitution(s);
      instMap.set(s.issuerId, institution);
    }

    // Check if seed certificates already exist (idempotent)
    const existingCount = this.dbService.db
      .prepare('SELECT COUNT(*) AS cnt FROM issued_certificates')
      .get();
    if (Number(existingCount?.cnt || 0) > 0) {
      return;
    }

    this.logger.log('Seeding demo certificates and uploaded documents...');

    // 4. Seed the 7 required certificate scenarios
    // Scenario 1: Original matching certificate (trainee01, ISS-001)
    {
      const inst = instMap.get('ISS-001')!;
      const pdfSpec = {
        certificateId: 'CERT-ISS001-2025-0001',
        documentUri: `${inst.orgId}-DEGREE-CERT-ISS001-2025-0001`,
        institutionName: inst.name,
        issuerId: inst.issuerId,
        studentName: 'Aarav Sharma',
        studentId: 'DU-2021-CS-101',
        studentDob: '15-05-2001',
        qualification: 'Bachelor of Technology in Computer Science',
        course: 'B.Tech Computer Science and Engineering',
        certificateType: 'DEGREE',
        examinationName: 'Final Year Degree Examination',
        issueDate: '2025-05-20',
        result: 'PASS',
        marksTotal: '875',
        marksMax: '1000',
        cgpa: '8.92',
        grade: 'A+',
        status: 'ISSUED' as const,
      };
      const pdf = await this.pdfGenerator.generateCertificatePdf(pdfSpec);
      this.certificatesService.issueCertificate(
        {
          ...pdfSpec,
          institutionId: inst.id,
          traineeId: trainees[0].id,
          examinationMonth: 'MAY',
          examinationYear: '2025',
          percentage: '87.5',
          cgpaMax: '10.0',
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
            {
              name: 'Information Security',
              code: 'CS402',
              marksTheory: 72,
              marksMaxTheory: 80,
              marksPractical: 17,
              marksMaxPractical: 20,
              marksTotal: 89,
              marksMax: 100,
              gp: '8.9',
              gpMax: '10.0',
              grade: 'A',
            },
          ],
          scenarioTag: 'ORIGINAL_MATCHING',
        },
        pdf,
        'CERT-ISS001-2025-0001.pdf',
        'application/pdf',
      );
    }

    // Scenario 2: Modified certificate (PDF displays altered marks/grade vs original issuer record)
    {
      const inst = instMap.get('ISS-002')!;
      const docUri = `${inst.orgId}-TRADE-CERT-ISS002-2025-0002`;
      const pdfWithModifiedMarks =
        await this.pdfGenerator.generateCertificatePdf({
          certificateId: 'CERT-ISS002-2025-0002',
          documentUri: docUri,
          institutionName: inst.name,
          issuerId: inst.issuerId,
          studentName: 'Aarav Sharma',
          studentId: 'DTI-2025-042',
          studentDob: '15-05-2001',
          qualification: 'Advanced Cloud Infrastructure Certificate',
          course: 'Cloud Infrastructure & DevOps',
          certificateType: 'TRADE',
          examinationName: 'National Skill Assessment',
          issueDate: '2025-06-15',
          result: 'PASS',
          marksTotal: '990', // Altered in PDF (original record is 740)
          marksMax: '1000',
          cgpa: '9.9',
          grade: 'A++', // Altered in PDF (original record is B+)
          status: 'ISSUED',
          extraNote:
            'Scenario 2: PDF values intentionally differ from issuer record',
        });
      this.certificatesService.issueCertificate(
        {
          certificateId: 'CERT-ISS002-2025-0002',
          documentUri: docUri,
          institutionId: inst.id,
          traineeId: trainees[0].id,
          studentName: 'Aarav Sharma',
          studentId: 'DTI-2025-042',
          studentDob: '15-05-2001',
          qualification: 'Advanced Cloud Infrastructure Certificate',
          course: 'Cloud Infrastructure & DevOps',
          certificateType: 'TRADE',
          examinationName: 'National Skill Assessment',
          examinationMonth: 'JUNE',
          examinationYear: '2025',
          issueDate: '2025-06-15',
          result: 'PASS',
          marksTotal: '740',
          marksMax: '1000',
          percentage: '74.0',
          cgpa: '7.4',
          cgpaMax: '10.0',
          grade: 'B+',
          scenarioTag: 'MODIFIED_CERTIFICATE',
        },
        pdfWithModifiedMarks,
        'CERT-ISS002-2025-0002.pdf',
        'application/pdf',
      );
    }

    // Scenario 3: Incorrect student name (PDF displays mismatched student name vs issuer record / trainee02)
    {
      const inst = instMap.get('ISS-003')!;
      const docUri = `${inst.orgId}-DIPLO-CERT-ISS003-2025-0003`;
      const pdfWrongName = await this.pdfGenerator.generateCertificatePdf({
        certificateId: 'CERT-ISS003-2025-0003',
        documentUri: docUri,
        institutionName: inst.name,
        issuerId: inst.issuerId,
        studentName: 'Priya N. Wrongname', // Mismatched name in PDF
        studentId: 'DTC-2024-219',
        studentDob: '22-08-2000',
        qualification: 'Diploma in Industrial Automation',
        course: 'Industrial Automation & Robotics',
        certificateType: 'DIPLO',
        examinationName: 'Diploma Final Examination',
        issueDate: '2025-04-10',
        result: 'PASS',
        marksTotal: '420',
        marksMax: '500',
        cgpa: '8.4',
        grade: 'A',
        status: 'ISSUED',
        extraNote:
          'Scenario 3: PDF student name intentionally differs from issuer record',
      });
      this.certificatesService.issueCertificate(
        {
          certificateId: 'CERT-ISS003-2025-0003',
          documentUri: docUri,
          institutionId: inst.id,
          traineeId: trainees[1].id,
          studentName: 'Priya Nair',
          studentId: 'DTC-2024-219',
          studentDob: '22-08-2000',
          qualification: 'Diploma in Industrial Automation',
          course: 'Industrial Automation & Robotics',
          certificateType: 'DIPLO',
          examinationName: 'Diploma Final Examination',
          examinationMonth: 'APRIL',
          examinationYear: '2025',
          issueDate: '2025-04-10',
          result: 'PASS',
          marksTotal: '420',
          marksMax: '500',
          percentage: '84.0',
          cgpa: '8.4',
          cgpaMax: '10.0',
          grade: 'A',
          scenarioTag: 'INCORRECT_STUDENT_NAME',
        },
        pdfWrongName,
        'CERT-ISS003-2025-0003.pdf',
        'application/pdf',
      );
    }

    // Scenario 4: Incorrect certificate number (PDF shows wrong certificate number vs issuer record, trainee03)
    {
      const inst = instMap.get('ISS-001')!;
      const docUri = `${inst.orgId}-HSCER-CERT-ISS001-2025-0004`;
      const pdfWrongCertNo = await this.pdfGenerator.generateCertificatePdf({
        certificateId: 'CERT-ISS001-9999-WRONG', // Wrong cert number in PDF
        documentUri: docUri,
        institutionName: inst.name,
        issuerId: inst.issuerId,
        studentName: 'Rohan Verma',
        studentId: 'DU-2022-EC-305',
        studentDob: '10-11-2001',
        qualification: 'Bachelor of Science in Data Analytics',
        course: 'B.Sc Data Analytics',
        certificateType: 'HSCER',
        examinationName: 'Annual University Examination',
        issueDate: '2025-05-05',
        result: 'PASS',
        marksTotal: '810',
        marksMax: '1000',
        cgpa: '8.1',
        grade: 'A',
        status: 'ISSUED',
        extraNote: 'Scenario 4: PDF certificate number intentionally differs',
      });
      this.certificatesService.issueCertificate(
        {
          certificateId: 'CERT-ISS001-2025-0004',
          documentUri: docUri,
          institutionId: inst.id,
          traineeId: trainees[2].id,
          studentName: 'Rohan Verma',
          studentId: 'DU-2022-EC-305',
          studentDob: '10-11-2001',
          qualification: 'Bachelor of Science in Data Analytics',
          course: 'B.Sc Data Analytics',
          certificateType: 'HSCER',
          examinationName: 'Annual University Examination',
          examinationMonth: 'MAY',
          examinationYear: '2025',
          issueDate: '2025-05-05',
          result: 'PASS',
          marksTotal: '810',
          marksMax: '1000',
          percentage: '81.0',
          cgpa: '8.1',
          cgpaMax: '10.0',
          grade: 'A',
          scenarioTag: 'INCORRECT_CERTIFICATE_NUMBER',
        },
        pdfWrongCertNo,
        'CERT-ISS001-2025-0004.pdf',
        'application/pdf',
      );
    }

    // Scenario 5: Revoked certificate (trainee04, ISS-004)
    {
      const inst = instMap.get('ISS-004')!;
      const docUri = `${inst.orgId}-SSCER-CERT-ISS004-2025-0005`;
      const pdfSpec = {
        certificateId: 'CERT-ISS004-2025-0005',
        documentUri: docUri,
        institutionName: inst.name,
        issuerId: inst.issuerId,
        studentName: 'Sneha Kulkarni',
        studentId: 'GOV-TRN-2024-412',
        studentDob: '03-02-1999',
        qualification: 'Government Vocational Competency Certificate',
        course: 'Public Sector Digital Systems',
        certificateType: 'SSCER',
        examinationName: 'State Trade Competency Test',
        issueDate: '2025-03-12',
        result: 'PASS',
        marksTotal: '450',
        marksMax: '500',
        cgpa: '9.0',
        grade: 'A+',
        status: 'REVOKED',
        extraNote: 'Scenario 5: Certificate revoked by issuing department',
      };
      const pdf = await this.pdfGenerator.generateCertificatePdf(pdfSpec);
      this.certificatesService.issueCertificate(
        {
          ...pdfSpec,
          institutionId: inst.id,
          traineeId: trainees[3].id,
          examinationMonth: 'MARCH',
          examinationYear: '2025',
          percentage: '90.0',
          cgpaMax: '10.0',
          status: 'REVOKED',
          statusReason: 'Revoked due to administrative audit discrepancy',
          scenarioTag: 'REVOKED_CERTIFICATE',
        },
        pdf,
        'CERT-ISS004-2025-0005.pdf',
        'application/pdf',
      );
    }

    // Scenario 6: Missing issuer record (trainee05, ISS-002 — issued doc exists, NO row in issuer_records)
    {
      const inst = instMap.get('ISS-002')!;
      const docUri = `${inst.orgId}-TRADE-CERT-ISS002-2025-0006`;
      const pdfSpec = {
        certificateId: 'CERT-ISS002-2025-0006',
        documentUri: docUri,
        institutionName: inst.name,
        issuerId: inst.issuerId,
        studentName: 'Vikram Patel',
        studentId: 'DTI-2025-518',
        studentDob: '19-07-2002',
        qualification: 'Cybersecurity Operations Technician',
        course: 'SOC Analyst Foundation',
        certificateType: 'TRADE',
        examinationName: 'Practical Security Assessment',
        issueDate: '2025-07-01',
        result: 'PASS',
        marksTotal: '390',
        marksMax: '500',
        cgpa: '7.8',
        grade: 'B+',
        status: 'ISSUED' as const,
        extraNote: 'Scenario 6: Independent issuer record intentionally absent',
      };
      const pdf = await this.pdfGenerator.generateCertificatePdf(pdfSpec);
      this.certificatesService.issueCertificate(
        {
          ...pdfSpec,
          institutionId: inst.id,
          traineeId: trainees[4].id,
          examinationMonth: 'JULY',
          examinationYear: '2025',
          percentage: '78.0',
          cgpaMax: '10.0',
          skipIssuerRecord: true,
          scenarioTag: 'MISSING_ISSUER_RECORD',
        },
        pdf,
        'CERT-ISS002-2025-0006.pdf',
        'application/pdf',
      );
    }

    // Scenario 7: Different PDF bytes with matching key fields (trainee01, ISS-003)
    {
      const inst = instMap.get('ISS-003')!;
      const docUri = `${inst.orgId}-DIPLO-CERT-ISS003-2025-0007`;
      const pdfAltLayout = await this.pdfGenerator.generateCertificatePdf({
        certificateId: 'CERT-ISS003-2025-0007',
        documentUri: docUri,
        institutionName: inst.name,
        issuerId: inst.issuerId,
        studentName: 'Aarav Sharma',
        studentId: 'DTC-2025-701',
        studentDob: '15-05-2001',
        qualification: 'Post Graduate Diploma in Embedded Systems',
        course: 'Embedded Systems Engineering',
        certificateType: 'DIPLO',
        examinationName: 'Winter Technical Board Exam',
        issueDate: '2025-08-01',
        result: 'PASS',
        marksTotal: '465',
        marksMax: '500',
        cgpa: '9.3',
        grade: 'A+',
        status: 'ISSUED',
        extraNote:
          'Scenario 7: Re-exported PDF with different byte layout/metadata but identical key academic fields',
      });
      this.certificatesService.issueCertificate(
        {
          certificateId: 'CERT-ISS003-2025-0007',
          documentUri: docUri,
          institutionId: inst.id,
          traineeId: trainees[0].id,
          studentName: 'Aarav Sharma',
          studentId: 'DTC-2025-701',
          studentDob: '15-05-2001',
          qualification: 'Post Graduate Diploma in Embedded Systems',
          course: 'Embedded Systems Engineering',
          certificateType: 'DIPLO',
          examinationName: 'Winter Technical Board Exam',
          examinationMonth: 'AUGUST',
          examinationYear: '2025',
          issueDate: '2025-08-01',
          result: 'PASS',
          marksTotal: '465',
          marksMax: '500',
          percentage: '93.0',
          cgpa: '9.3',
          cgpaMax: '10.0',
          grade: 'A+',
          scenarioTag: 'DIFFERENT_PDF_BYTES_MATCHING_FIELDS',
        },
        pdfAltLayout,
        'CERT-ISS003-2025-0007.pdf',
        'application/pdf',
      );
    }

    // 5. Seed a personal Uploaded Document for trainee01 so Issued vs Uploaded separation is demonstrated
    const personalPdf = await this.pdfGenerator.generateSimpleDocumentPdf(
      'Personal Scanned Document (Self-Uploaded)',
      [
        'Owner: Aarav Sharma (trainee01)',
        'Category: UPLOADED (Not Institution-Issued / Not Issuer-Verified)',
        'Document Type: PERSONAL_RESUME',
        'Note: Must never be exposed via documents:issued:read scope.',
      ],
    );
    this.certificatesService.uploadPersonalDocument(
      trainees[0].id,
      'PERSONAL_RESUME',
      'Aarav Sharma Self-Uploaded Resume',
      personalPdf,
      'aarav_resume_self_uploaded.pdf',
      'application/pdf',
    );

    this.logger.log('Seed data initialized successfully.');
  }
}
