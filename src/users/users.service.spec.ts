import { resetCachedConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let dbService: DatabaseService;
  let usersService: UsersService;

  beforeEach(() => {
    process.env.DATABASE_PATH = ':memory:';
    resetCachedConfig();
    dbService = new DatabaseService();
    usersService = new UsersService(dbService);
  });

  afterEach(() => {
    dbService.onModuleDestroy();
    delete process.env.DATABASE_PATH;
    resetCachedConfig();
  });

  it('creates users with scrypt password hashes and authenticates valid credentials only', () => {
    const user = usersService.createUser({
      username: 'trainee_unit',
      password: 'SecretPassword!1',
      role: 'trainee',
      name: 'Unit Test Trainee',
      email: 'unit@demo.local',
      dob: '01-01-2000',
    });

    expect(user.id).toBeTruthy();
    expect(
      usersService.authenticate('trainee_unit', 'SecretPassword!1', 'trainee')
        ?.id,
    ).toBe(user.id);
    expect(
      usersService.authenticate('trainee_unit', 'WrongPassword', 'trainee'),
    ).toBeNull();
    expect(
      usersService.authenticate('unknown_user', 'SecretPassword!1', 'trainee'),
    ).toBeNull();
    expect(
      usersService.authenticate('trainee_unit', 'SecretPassword!1', 'admin'),
    ).toBeNull();

    usersService.updateStatus(user.id, 'SUSPENDED');
    expect(
      usersService.authenticate('trainee_unit', 'SecretPassword!1', 'trainee'),
    ).toBeNull();
  });

  it('returns only scope-appropriate OIDC claims from findOidcAccount', async () => {
    const user = usersService.createUser({
      username: 'claim_user',
      password: 'Password!1',
      role: 'trainee',
      name: 'Claim Tester',
      email: 'claims@demo.local',
      phone: '+91-9999999999',
      dob: '12-12-2000',
      gender: 'F',
    });

    const account = await usersService.findOidcAccount(user.id);
    expect(account).toBeDefined();

    const openidOnly = await account!.claims('id_token', 'openid');
    expect(openidOnly).toEqual({ sub: user.id });

    const withProfileAndEmail = await account!.claims(
      'userinfo',
      'openid profile email documents:issued:read',
    );
    expect(withProfileAndEmail.sub).toBe(user.id);
    expect(withProfileAndEmail.name).toBe('Claim Tester');
    expect(withProfileAndEmail.email).toBe('claims@demo.local');
    expect(withProfileAndEmail.phone_number).toBeUndefined();
  });
});
