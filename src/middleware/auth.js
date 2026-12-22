import { env } from '../config/env.js';
import { repository } from '../db/repository.js';
import { verifyJwt } from '../utils/crypto.js';
import { sendError } from '../utils/errors.js';

export function isDeveloperEmail(email) {
  if (!email) return false;
  return env.developerEmails.has(email.trim().toLowerCase());
}

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(authHeader);
    if (!match) {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Authentication token required.');
    }

    const claims = verifyJwt(match[1].trim(), env.jwtAccessSecret);
    if (!claims || typeof claims.sub !== 'string') {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Invalid or expired authentication token.');
    }

    const user = await repository.findUserById(claims.sub);
    if (!user || user.accountStatus !== 'active') {
      return sendError(res, 401, 'UNAUTHENTICATED', 'Account is not active or no longer exists.');
    }

    // Strict ownership rule: identity comes ONLY from verified auth context.
    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      isDeveloper: isDeveloperEmail(user.email),
    };
    return next();
  } catch {
    return sendError(res, 401, 'UNAUTHENTICATED', 'Authentication failed.');
  }
}

export function requireDeveloper(req, res, next) {
  if (!req.user?.isDeveloper) {
    return sendError(
      res,
      403,
      'FORBIDDEN',
      'Developer analytics are restricted to authorized developer accounts.'
    );
  }
  return next();
}
