import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config({ quiet: true });

export interface RequesterClientConfig {
  clientId: string;
  clientName: string;
  description: string;
  clientSecret?: string;
  tokenEndpointAuthMethod:
    | 'none'
    | 'client_secret_basic'
    | 'client_secret_post';
  redirectUris: string[];
  allowedScopes: string[];
}

export interface AppConfig {
  port: number;
  issuerUrl: string;
  databasePath: string;
  storageDir: string;
  maxUploadBytes: number;
  cookieKeys: string[];
  sessionSecret: string;
  jwks: { keys: Record<string, any>[] };
  requesterClient: RequesterClientConfig;
  enableDemoClient: boolean;
  demoPasswords: {
    trainee: string;
    issuerAdmin: string;
    mockAdmin: string;
  };
  seedOnStart: boolean;
  secureCookies: boolean;
}

interface PersistedDevSecrets {
  cookieKeys: string[];
  sessionSecret: string;
  jwks: { keys: Record<string, any>[] };
}

function generateRsaJwk(): Record<string, any> {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwk = privateKey.export({ format: 'jwk' }) as Record<string, any>;
  const kid = crypto
    .createHash('sha256')
    .update(`${jwk.n}:${jwk.e}`)
    .digest('base64url')
    .slice(0, 32);
  return {
    ...jwk,
    kid,
    use: 'sig',
    alg: 'RS256',
  };
}

function loadOrCreateDevSecrets(keysFilePath: string): PersistedDevSecrets {
  const dir = path.dirname(keysFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (fs.existsSync(keysFilePath)) {
    try {
      const raw = fs.readFileSync(keysFilePath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedDevSecrets;
      if (
        Array.isArray(parsed.cookieKeys) &&
        parsed.cookieKeys.length > 0 &&
        typeof parsed.sessionSecret === 'string' &&
        parsed.jwks?.keys?.length > 0
      ) {
        return parsed;
      }
    } catch {
      // Regenerate below if corrupted
    }
  }

  const generated: PersistedDevSecrets = {
    cookieKeys: [crypto.randomBytes(32).toString('base64url')],
    sessionSecret: crypto.randomBytes(32).toString('base64url'),
    jwks: { keys: [generateRsaJwk()] },
  };
  fs.writeFileSync(keysFilePath, JSON.stringify(generated, null, 2), {
    mode: 0o600,
  });
  return generated;
}

function parseList(value: string | undefined, fallback: string[]): string[] {
  if (!value || !value.trim()) {
    return fallback;
  }
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

let cachedConfig: AppConfig | null = null;

export function getAppConfig(forceReload = false): AppConfig {
  if (cachedConfig && !forceReload) {
    return cachedConfig;
  }

  const port = Number(process.env.PORT || 3001);
  const issuerUrl = (
    process.env.ISSUER_URL || `http://localhost:${port}`
  ).replace(/\/+$/, '');

  const databasePath =
    process.env.DATABASE_PATH ||
    path.resolve(process.cwd(), 'data', 'mock-digilocker.sqlite');

  const storageDir =
    process.env.STORAGE_DIR || path.resolve(process.cwd(), 'data', 'uploads');

  const keysFilePath =
    databasePath === ':memory:'
      ? path.resolve(process.cwd(), 'data', 'oidc-test-keys.json')
      : path.join(path.dirname(databasePath), 'oidc-keys.json');

  const needsGeneratedSecrets =
    !process.env.OIDC_COOKIE_KEYS ||
    !process.env.SESSION_SECRET ||
    !process.env.OIDC_JWKS_JSON;

  const devSecrets = needsGeneratedSecrets
    ? loadOrCreateDevSecrets(keysFilePath)
    : null;

  const cookieKeys = process.env.OIDC_COOKIE_KEYS
    ? parseList(process.env.OIDC_COOKIE_KEYS, [])
    : devSecrets!.cookieKeys;

  const sessionSecret = process.env.SESSION_SECRET || devSecrets!.sessionSecret;

  let jwks: { keys: Record<string, any>[] };
  if (process.env.OIDC_JWKS_JSON) {
    jwks = JSON.parse(process.env.OIDC_JWKS_JSON);
  } else {
    jwks = devSecrets!.jwks;
  }

  const clientSecret = process.env.OIDC_REQUESTER_CLIENT_SECRET || undefined;
  const authMethodEnv = process.env.OIDC_REQUESTER_AUTH_METHOD as
    | 'none'
    | 'client_secret_basic'
    | 'client_secret_post'
    | undefined;
  const tokenEndpointAuthMethod =
    authMethodEnv || (clientSecret ? 'client_secret_post' : 'none');

  const requesterClient: RequesterClientConfig = {
    clientId: process.env.OIDC_REQUESTER_CLIENT_ID || 'capacity-connect',
    clientName: process.env.OIDC_REQUESTER_CLIENT_NAME || 'Capacity Connect',
    description:
      process.env.OIDC_REQUESTER_DESCRIPTION ||
      'Capacity Connect is requesting permission to view and retrieve your institution-issued digital certificates for trainee registration and certificate verification.',
    clientSecret,
    tokenEndpointAuthMethod,
    redirectUris: parseList(process.env.OIDC_REQUESTER_REDIRECT_URIS, [
      'http://localhost:3000/api/auth/digilocker/callback',
      'http://localhost:5173/auth/callback',
      `${issuerUrl}/callback`,
    ]),
    allowedScopes: parseList(process.env.OIDC_REQUESTER_ALLOWED_SCOPES, [
      'openid',
      'offline_access',
      'profile',
      'email',
      'documents:issued:read',
    ]),
  };

  cachedConfig = {
    port,
    issuerUrl,
    databasePath,
    storageDir,
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024),
    cookieKeys,
    sessionSecret,
    jwks,
    requesterClient,
    enableDemoClient: process.env.ENABLE_DEMO_CLIENT !== 'false',
    demoPasswords: {
      trainee: process.env.DEMO_TRAINEE_PASSWORD || 'Trainee@123',
      issuerAdmin: process.env.DEMO_ISSUER_PASSWORD || 'Issuer@123',
      mockAdmin: process.env.DEMO_ADMIN_PASSWORD || 'Admin@123',
    },
    seedOnStart: process.env.SEED_ON_START !== 'false',
    secureCookies:
      process.env.SECURE_COOKIES === 'true' || issuerUrl.startsWith('https://'),
  };

  return cachedConfig;
}

export function resetCachedConfig() {
  cachedConfig = null;
}
