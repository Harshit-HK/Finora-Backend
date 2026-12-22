import { env } from '../config/env.js';
import { repository } from '../db/repository.js';
import { isDeveloperEmail } from '../middleware/auth.js';
import {
  generateRefreshToken,
  hashPassword,
  sha256,
  signJwt,
  verifyPassword,
} from '../utils/crypto.js';
import { sendError, sendOk } from '../utils/errors.js';

const REFRESH_COOKIE_NAME = 'finora_refresh';

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function setRefreshCookie(res, token) {
  const maxAgeSec = env.refreshTtlDays * 24 * 60 * 60;
  res.setHeader(
    'Set-Cookie',
    [
      `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
      `Path=/api/v1/auth`,
      `Max-Age=${maxAgeSec}`,
      'HttpOnly',
      'SameSite=Lax',
      ...(env.cookieSecure ? ['Secure'] : []),
    ].join('; ')
  );
}

function clearRefreshCookie(res) {
  res.setHeader(
    'Set-Cookie',
    [
      `${REFRESH_COOKIE_NAME}=`,
      'Path=/api/v1/auth',
      'Max-Age=0',
      'HttpOnly',
      'SameSite=Lax',
      ...(env.cookieSecure ? ['Secure'] : []),
    ].join('; ')
  );
}

function publicUser(user) {
  // Explicitly omit passwordHash from every API response!
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    profileImage: user.profileImage || null,
    isDeveloper: isDeveloperEmail(user.email),
    createdAt: user.createdAt,
  };
}

async function issueSessionTokens(res, user) {
  const accessToken = signJwt(
    { sub: user.id },
    env.jwtAccessSecret,
    env.jwtAccessTtlSec
  );
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(
    Date.now() + env.refreshTtlDays * 24 * 60 * 60 * 1000
  ).toISOString();

  const savedRefresh = await repository.saveRefreshToken({
    tokenHash: sha256(refreshToken),
    userId: user.id,
    expiresAt,
  });

  setRefreshCookie(res, refreshToken);
  return { accessToken, expiresInSec: env.jwtAccessTtlSec, refreshRecordId: savedRefresh.id };
}

export async function register(req, res) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (name.length < 2 || name.length > 120) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Name must be between 2 and 120 characters.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Please provide a valid email address.');
  }
  if (password.length < 8) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Password must be at least 8 characters.');
  }

  const user = await repository.createUser({
    name,
    email,
    passwordHash: hashPassword(password),
  });
  if (!user) {
    return sendError(res, 409, 'DUPLICATE_RESOURCE', 'An account with this email already exists.');
  }

  const { accessToken, expiresInSec } = await issueSessionTokens(res, user);
  return sendOk(res, { user: publicUser(user), accessToken, expiresInSec }, 201);
}

export async function login(req, res) {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const user = await repository.findUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return sendError(res, 401, 'UNAUTHENTICATED', 'Invalid email or password.');
  }

  const { accessToken, expiresInSec } = await issueSessionTokens(res, user);
  return sendOk(res, { user: publicUser(user), accessToken, expiresInSec });
}

export async function refresh(req, res) {
  const cookies = parseCookies(req.headers.cookie || '');
  const rawToken = cookies[REFRESH_COOKIE_NAME];
  if (!rawToken) {
    return sendError(res, 401, 'UNAUTHENTICATED', 'Missing refresh session.');
  }

  const tokenHash = sha256(rawToken);
  const stored = await repository.findRefreshTokenByHash(tokenHash);
  if (!stored || stored.revokedAt || new Date(stored.expiresAt).getTime() <= Date.now()) {
    clearRefreshCookie(res);
    return sendError(res, 401, 'UNAUTHENTICATED', 'Refresh session expired or revoked.');
  }

  const user = await repository.findUserById(stored.userId);
  if (!user || user.accountStatus !== 'active') {
    clearRefreshCookie(res);
    return sendError(res, 401, 'UNAUTHENTICATED', 'Account not found or inactive.');
  }

  // Rotate refresh token immediately
  const next = await issueSessionTokens(res, user);
  await repository.revokeRefreshToken(tokenHash, next.refreshRecordId);

  return sendOk(res, {
    user: publicUser(user),
    accessToken: next.accessToken,
    expiresInSec: next.expiresInSec,
  });
}

export async function logout(req, res) {
  const cookies = parseCookies(req.headers.cookie || '');
  const rawToken = cookies[REFRESH_COOKIE_NAME];
  if (rawToken) {
    await repository.revokeRefreshToken(sha256(rawToken));
  }
  clearRefreshCookie(res);
  return sendOk(res, { loggedOut: true });
}

export function me(req, res) {
  return sendOk(res, { user: req.user });
}
