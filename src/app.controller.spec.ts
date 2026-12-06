import { Test, TestingModule } from '@nestjs/testing';
import { OidcService } from 'nest-oidc-provider';
import { AppController } from './app.controller';
import { InstitutionsService } from './institutions/institutions.service';
import { UsersService } from './users/users.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        { provide: OidcService, useValue: { getSession: jest.fn() } },
        {
          provide: InstitutionsService,
          useValue: { listInstitutions: () => [] },
        },
        { provide: UsersService, useValue: { findById: jest.fn() } },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('health', () => {
    it('should return ok status for mock-digilocker', () => {
      const res = appController.health();
      expect(res.status).toBe('ok');
      expect(res.service).toBe('mock-digilocker');
    });
  });
});
