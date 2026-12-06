import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { resetCachedConfig } from '../config/app-config';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  let tempDir: string;
  let service: StorageService;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdl-storage-test-'));
    process.env.STORAGE_DIR = tempDir;
    process.env.MAX_UPLOAD_BYTES = String(1024 * 1024);
    resetCachedConfig();
    service = new StorageService();
  });

  afterEach(() => {
    delete process.env.STORAGE_DIR;
    delete process.env.MAX_UPLOAD_BYTES;
    resetCachedConfig();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('stores valid PDF buffers safely and reads them back', () => {
    const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const saved = service.saveBuffer(
      'issued',
      pdfBuf,
      '../../evil.pdf',
      'application/pdf',
    );
    expect(saved.fileKey).toMatch(/^issued\/[a-f0-9-]+\.pdf$/);
    expect(saved.originalFilename).toBe('evil.pdf');
    expect(service.readBuffer(saved.fileKey).equals(pdfBuf)).toBe(true);
  });

  it('rejects mismatched magic bytes', () => {
    const fakePdf = Buffer.from('NOT_A_PDF_FILE');
    expect(() =>
      service.saveBuffer('issued', fakePdf, 'fake.pdf', 'application/pdf'),
    ).toThrow(BadRequestException);
  });

  it('rejects path traversal on readBuffer', () => {
    expect(() => service.readBuffer('../etc/passwd')).toThrow(
      BadRequestException,
    );
  });
});
