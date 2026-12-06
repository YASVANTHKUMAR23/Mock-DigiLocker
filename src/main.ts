import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as fs from 'fs';
import { join } from 'path';
import { text, urlencoded } from 'body-parser';
import * as cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { getAppConfig } from './config/app-config';

export function configureApp(app: NestExpressApplication): INestApplication {
  const candidateOne = join(__dirname, '..');
  const candidateTwo = join(__dirname, '..', '..');
  const baseDir = fs.existsSync(join(candidateOne, 'views'))
    ? candidateOne
    : candidateTwo;

  app.useStaticAssets(join(baseDir, 'public'));
  app.setBaseViewsDir(join(baseDir, 'views'));
  app.setViewEngine('ejs');

  app.use(cookieParser());
  app.use('/interaction', urlencoded({ extended: false }));
  app.use('/institution', urlencoded({ extended: false }));
  app.use('/locker', urlencoded({ extended: false }));
  app.use('/admin', urlencoded({ extended: false }));
  app.use(
    '/issuer',
    text({ type: ['application/xml', 'text/xml', 'text/plain'], limit: '1mb' }),
  );

  // Allow CORS for local requester testing if needed
  app.enableCors({
    origin: true,
    credentials: true,
  });

  return app;
}

async function bootstrap() {
  const config = getAppConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);

  await app.listen(config.port);

  const logger = new Logger('MockDigiLocker');
  logger.log(`Mock DigiLocker listening on ${config.issuerUrl}`);
  logger.log(
    `OIDC Discovery: ${config.issuerUrl}/oidc/.well-known/openid-configuration`,
  );
  logger.log(`Institution Portal: ${config.issuerUrl}/institution/login`);
  logger.log(`Trainee Locker Portal: ${config.issuerUrl}/locker/login`);
  logger.log(`Mock Admin Portal: ${config.issuerUrl}/admin/login`);
}

if (require.main === module) {
  bootstrap();
}
