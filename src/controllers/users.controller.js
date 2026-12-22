import { repository } from '../db/repository.js';
import { isDeveloperEmail } from '../middleware/auth.js';
import { hashPassword, verifyPassword } from '../utils/crypto.js';
import { sendError, sendOk } from '../utils/errors.js';

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    profileImage: user.profileImage || null,
    isDeveloper: isDeveloperEmail(user.email),
    createdAt: user.createdAt,
  };
}

export async function updateMyProfile(req, res) {
  const user = await repository.findUserById(req.user.id);
  if (!user) return sendError(res, 404, 'NOT_FOUND', 'Account not found.');

  const name =
    typeof req.body?.name === 'string' ? req.body.name.trim() : user.name;
  const requestedEmail =
    typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : user.email;
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';

  let profileImage = user.profileImage || null;
  if (req.body?.profileImage !== undefined) {
    if (req.body.profileImage === null || req.body.profileImage === '') {
      profileImage = null;
    } else if (
      typeof req.body.profileImage === 'string' &&
      req.body.profileImage.length <= 250_000 &&
      (req.body.profileImage.startsWith('data:image/') ||
        req.body.profileImage.startsWith('https://'))
    ) {
      profileImage = req.body.profileImage;
    } else {
      return sendError(
        res,
        400,
        'VALIDATION_ERROR',
        'Profile photo must be a valid image under ~180 KB.'
      );
    }
  }

  if (name.length < 2 || name.length > 120) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Name must be 2–120 characters.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedEmail)) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'Please enter a valid email address.');
  }

  // Changing email requires current password verification for security
  if (requestedEmail !== user.email) {
    if (!currentPassword || !verifyPassword(currentPassword, user.passwordHash)) {
      return sendError(
        res,
        401,
        'UNAUTHENTICATED',
        'Please enter your current password to change your email.'
      );
    }
  }

  const updated = await repository.updateUserProfile({
    id: user.id,
    name,
    email: requestedEmail,
    profileImage,
  });
  if (!updated) {
    return sendError(
      res,
      409,
      'DUPLICATE_RESOURCE',
      'That email address is already registered to another account.'
    );
  }
  return sendOk(res, { user: publicUser(updated) });
}

export async function changeMyPassword(req, res) {
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword =
    typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (newPassword.length < 8) {
    return sendError(
      res,
      400,
      'VALIDATION_ERROR',
      'New password must be at least 8 characters.'
    );
  }

  const user = await repository.findUserById(req.user.id);
  if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
    return sendError(
      res,
      401,
      'UNAUTHENTICATED',
      'Current password is incorrect.'
    );
  }

  await repository.updateUserPassword({
    id: user.id,
    passwordHash: hashPassword(newPassword),
  });
  return sendOk(res, { updated: true });
}
