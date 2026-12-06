import { Global, Module } from '@nestjs/common';
import { CertificatesService } from './certificates.service';
import { XmlGeneratorService } from './xml-generator.service';
import { PdfGeneratorService } from './pdf-generator.service';

@Global()
@Module({
  providers: [CertificatesService, XmlGeneratorService, PdfGeneratorService],
  exports: [CertificatesService, XmlGeneratorService, PdfGeneratorService],
})
export class CertificatesModule {}
