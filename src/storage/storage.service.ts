import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { getAppConfig } from '../config/app-config';
import { sha256Hex } from '../common/crypto.util';

export interface StoredFileResult {
  fileKey: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  sha256Hash: string;
}

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
};

@Injectable()
export class StorageService {
  private readonly rootDir: string;
  private readonly maxBytes: number;

  constructor() {
    const config = getAppConfig();
    this.rootDir = path.resolve(config.storageDir);
    this.maxBytes = config.maxUploadBytes;
    this.ensureDirs();
  }

  private ensureDirs() {
    for (const sub of ['issued', 'uploaded']) {
      const dir = path.join(this.rootDir, sub);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  }

  private validateMagicBytes(buffer: Buffer, mimeType: string) {
    if (buffer.length < 4) {
      throw new BadRequestException('Uploaded file is empty or corrupted');
    }
    if (mimeType === 'application/pdf') {
      const header = buffer.subarray(0, 5).toString('ascii');
      if (header !== '%PDF-') {
        throw new BadRequestException(
          'File contents do not match PDF signature',
        );
      }
    } else if (mimeType === 'image/png') {
      const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      if (!buffer.subarray(0, 4).equals(pngSig)) {
        throw new BadRequestException(
          'File contents do not match PNG signature',
        );
      }
    } else if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
      const jpgSig = Buffer.from([0xff, 0xd8, 0xff]);
      if (!buffer.subarray(0, 3).equals(jpgSig)) {
        throw new BadRequestException(
          'File contents do not match JPEG signature',
        );
      }
    }
  }

  saveBuffer(
    category: 'issued' | 'uploaded',
    buffer: Buffer,
    originalFilename: string,
    mimeType: string,
  ): StoredFileResult {
    if (!buffer || buffer.length === 0) {
      throw new BadRequestException('File data is missing');
    }
    if (buffer.length > this.maxBytes) {
      throw new BadRequestException(
        `File size exceeds maximum allowed limit of ${Math.floor(
          this.maxBytes / (1024 * 1024),
        )}MB`,
      );
    }

    const normalizedMime = (mimeType || '').toLowerCase().trim();
    const expectedExt =
      ALLOWED_MIME_EXTENSIONS[normalizedMime] ||
      (normalizedMime === 'application/x-pdf' ? '.pdf' : undefined);

    if (!expectedExt) {
      throw new BadRequestException(
        `Unsupported file type '${mimeType}'. Allowed types: PDF, PNG, JPEG.`,
      );
    }

    if (category === 'issued' && expectedExt !== '.pdf') {
      throw new BadRequestException('Issued certificates must be PDF files.');
    }

    const effectiveMime =
      normalizedMime === 'application/x-pdf'
        ? 'application/pdf'
        : normalizedMime === 'image/jpg'
          ? 'image/jpeg'
          : normalizedMime;

    this.validateMagicBytes(buffer, effectiveMime);

    const safeOriginal = path
      .basename(originalFilename || `document${expectedExt}`)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);

    const fileKey = `${category}/${crypto.randomUUID()}${expectedExt}`;
    const fullPath = this.resolveSafePath(fileKey);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);

    return {
      fileKey,
      originalFilename: safeOriginal,
      mimeType: effectiveMime,
      fileSize: buffer.length,
      sha256Hash: sha256Hex(buffer),
    };
  }

  private resolveSafePath(fileKey: string): string {
    const normalized = path.posix.normalize(fileKey).replace(/^\/+/, '');
    if (
      normalized.includes('..') ||
      (!normalized.startsWith('issued/') && !normalized.startsWith('uploaded/'))
    ) {
      throw new BadRequestException('Invalid file reference');
    }
    const resolved = path.resolve(this.rootDir, normalized);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new BadRequestException('Invalid file path');
    }
    return resolved;
  }

  readBuffer(fileKey: string): Buffer {
    const resolved = this.resolveSafePath(fileKey);
    if (!fs.existsSync(resolved)) {
      throw new NotFoundException('Stored document file not found');
    }
    return fs.readFileSync(resolved);
  }

  exists(fileKey: string): boolean {
    try {
      const resolved = this.resolveSafePath(fileKey);
      return fs.existsSync(resolved);
    } catch {
      return false;
    }
  }
}
