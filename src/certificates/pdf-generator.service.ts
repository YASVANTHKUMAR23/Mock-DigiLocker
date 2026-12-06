import { Injectable } from '@nestjs/common';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface CertificatePdfSpec {
  certificateId: string;
  documentUri: string;
  institutionName: string;
  issuerId: string;
  studentName: string;
  studentId: string;
  studentDob?: string;
  qualification: string;
  course: string;
  certificateType: string;
  examinationName: string;
  issueDate: string;
  result: string;
  marksTotal?: string;
  marksMax?: string;
  cgpa?: string;
  grade?: string;
  status: string;
  extraNote?: string;
}

@Injectable()
export class PdfGeneratorService {
  async generateCertificatePdf(spec: CertificatePdfSpec): Promise<Buffer> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]); // A4
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

    const drawLine = (
      text: string,
      y: number,
      size = 11,
      bold = false,
      color = rgb(0.12, 0.14, 0.18),
    ) => {
      page.drawText(text, {
        x: 56,
        y,
        size,
        font: bold ? fontBold : fontRegular,
        color,
      });
    };

    // Border
    page.drawRectangle({
      x: 32,
      y: 32,
      width: 531.28,
      height: 777.89,
      borderColor: rgb(0.15, 0.35, 0.65),
      borderWidth: 2,
    });

    drawLine(
      'MOCK DIGILOCKER - SIMULATED ACADEMIC CERTIFICATE',
      775,
      14,
      true,
      rgb(0.1, 0.28, 0.55),
    );
    drawLine(
      'Prototype Simulation Only - Not an Official Government DigiLocker Document',
      755,
      9,
      false,
      rgb(0.45, 0.45, 0.45),
    );

    drawLine(spec.institutionName.toUpperCase(), 715, 16, true);
    drawLine(`Simulated Issuer ID: ${spec.issuerId}`, 696, 10, false);

    drawLine(spec.qualification, 655, 14, true, rgb(0.1, 0.28, 0.55));
    drawLine(`Course / Program: ${spec.course}`, 635, 11, false);

    const rows: [string, string][] = [
      ['Certificate ID', spec.certificateId],
      ['Document URI', spec.documentUri],
      ['Certificate Type', spec.certificateType],
      ['Student Name', spec.studentName],
      ['Student ID', spec.studentId],
      ['Date of Birth', spec.studentDob || 'N/A'],
      ['Examination', spec.examinationName],
      ['Issue Date', spec.issueDate],
      ['Result', spec.result],
      [
        'Marks',
        spec.marksTotal && spec.marksMax
          ? `${spec.marksTotal} / ${spec.marksMax}`
          : spec.marksTotal || 'N/A',
      ],
      ['CGPA', spec.cgpa || 'N/A'],
      ['Grade', spec.grade || 'N/A'],
      ['Recorded Status', spec.status],
    ];

    let y = 595;
    for (const [label, value] of rows) {
      drawLine(`${label}:`, y, 11, true);
      page.drawText(String(value), {
        x: 210,
        y,
        size: 11,
        font: fontRegular,
        color: rgb(0.1, 0.1, 0.1),
      });
      y -= 26;
    }

    if (spec.extraNote) {
      drawLine(
        `Note: ${spec.extraNote}`,
        y - 16,
        10,
        false,
        rgb(0.4, 0.2, 0.2),
      );
    }

    drawLine(
      'Simulated Digital Verification Notice: Issued within Mock DigiLocker prototype.',
      75,
      9,
      false,
      rgb(0.4, 0.4, 0.4),
    );

    const bytes = await doc.save();
    return Buffer.from(bytes);
  }

  async generateSimpleDocumentPdf(
    title: string,
    lines: string[],
  ): Promise<Buffer> {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

    page.drawText(title, {
      x: 56,
      y: 770,
      size: 15,
      font: fontBold,
      color: rgb(0.1, 0.25, 0.5),
    });

    let y = 730;
    for (const line of lines) {
      page.drawText(line, {
        x: 56,
        y,
        size: 11,
        font: fontRegular,
        color: rgb(0.15, 0.15, 0.15),
      });
      y -= 22;
    }

    const bytes = await doc.save();
    return Buffer.from(bytes);
  }
}
