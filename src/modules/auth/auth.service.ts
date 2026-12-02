import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Request } from 'express';
import { env } from '../../config/env.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../../config/permissions.js';
import { User, IUser } from '../users/user.model.js';
import { Role } from '../roles/role.model.js';
import { RefreshToken, PasswordReset, LoginHistory } from './auth.model.js';
import { ApiError } from '../../utils/apiError.js';
import { recordAuditLog } from '../audit-logs/auditLog.service.js';
import { sendEmail } from '../../services/email.service.js';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateTokens(user: IUser) {
  const accessToken = jwt.sign(
    { sub: String(user._id), role: user.role },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessExpiresIn as jwt.SignOptions['expiresIn'] }
  );

  const rawRefreshToken = crypto.randomBytes(48).toString('hex');
  return { accessToken, rawRefreshToken };
}

async function resolveUserPermissions(user: IUser): Promise<string[]> {
  let rolePerms: string[] = DEFAULT_ROLE_PERMISSIONS[user.role] || [];
  if (user.roleId) {
    const roleDoc = await Role.findById(user.roleId).lean();
    if (roleDoc?.permissions?.length) {
      rolePerms = roleDoc.permissions;
    }
  }
  return Array.from(new Set([...rolePerms, ...(user.customPermissions || [])]));
}

export function serializeUser(user: IUser, permissions: string[]) {
  return {
    id: String(user._id),
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    middleName: user.middleName,
    role: user.role,
    institutionId: user.institutionId ? String(user.institutionId) : null,
    status: user.status,
    phone: user.phone,
    themePreference: user.themePreference || 'dark',
    lastLoginAt: user.lastLoginAt,
    permissions,
  };
}

export async function loginUser(email: string, password: string, req: Request) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail, isDeleted: false }).select('+passwordHash');

  if (!user) {
    await LoginHistory.create({
      email: normalizedEmail,
      status: 'FAILED',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      failureReason: 'User not found',
    });
    throw ApiError.unauthorized('Invalid email or password');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    await LoginHistory.create({
      userId: user._id,
      email: normalizedEmail,
      status: 'FAILED',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      failureReason: 'Incorrect password',
    });
    throw ApiError.unauthorized('Invalid email or password');
  }

  if (user.status !== 'ACTIVE') {
    await LoginHistory.create({
      userId: user._id,
      email: normalizedEmail,
      status: 'LOCKED',
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      failureReason: `Account ${user.status}`,
    });
    throw ApiError.forbidden(`Your account is currently ${user.status.toLowerCase()}`);
  }

  user.lastLoginAt = new Date();
  await user.save();

  const { accessToken, rawRefreshToken } = generateTokens(user);
  const familyId = crypto.randomUUID();
  const refreshExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    userId: user._id,
    tokenHash: hashToken(rawRefreshToken),
    familyId,
    expiresAt: refreshExpires,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  await LoginHistory.create({
    userId: user._id,
    email: normalizedEmail,
    status: 'SUCCESS',
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  await recordAuditLog({
    userId: String(user._id),
    userEmail: user.email,
    role: user.role,
    institutionId: user.institutionId ? String(user.institutionId) : null,
    action: 'LOGIN',
    module: 'AUTH',
    resourceId: String(user._id),
    req,
  });

  const permissions = await resolveUserPermissions(user);
  return {
    user: serializeUser(user, permissions),
    accessToken,
    refreshToken: rawRefreshToken,
  };
}

export async function rotateRefreshToken(rawToken: string, req: Request) {
  if (!rawToken) {
    throw ApiError.unauthorized('Refresh token missing');
  }

  const tokenHash = hashToken(rawToken);
  const existing = await RefreshToken.findOne({ tokenHash });

  if (!existing) {
    throw ApiError.unauthorized('Invalid refresh token');
  }

  // Reuse detection: if token was already revoked, revoke entire family
  if (existing.revokedAt) {
    await RefreshToken.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    throw ApiError.unauthorized('Refresh token reuse detected. Please log in again.');
  }

  if (existing.expiresAt < new Date()) {
    throw ApiError.unauthorized('Refresh token expired');
  }

  const user = await User.findOne({ _id: existing.userId, isDeleted: false });
  if (!user || user.status !== 'ACTIVE') {
    throw ApiError.unauthorized('User account is inactive');
  }

  const { accessToken, rawRefreshToken: newRawRefresh } = generateTokens(user);
  const newHash = hashToken(newRawRefresh);

  existing.revokedAt = new Date();
  existing.replacedByTokenHash = newHash;
  await existing.save();

  await RefreshToken.create({
    userId: user._id,
    tokenHash: newHash,
    familyId: existing.familyId,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });

  const permissions = await resolveUserPermissions(user);
  return {
    user: serializeUser(user, permissions),
    accessToken,
    refreshToken: newRawRefresh,
  };
}

export async function logoutUser(rawRefreshToken: string | undefined, userId?: string, req?: Request) {
  if (rawRefreshToken) {
    await RefreshToken.updateOne(
      { tokenHash: hashToken(rawRefreshToken), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }
  if (userId) {
    await recordAuditLog({
      userId,
      action: 'LOGOUT',
      module: 'AUTH',
      resourceId: userId,
      req,
    });
  }
}

export async function requestPasswordReset(email: string) {
  const user = await User.findOne({ email: email.toLowerCase().trim(), isDeleted: false });
  if (!user) {
    // Do not leak account existence
    return { emailSent: false, message: 'If the email exists, a reset link has been generated.' };
  }

  const rawToken = crypto.randomBytes(32).toString('hex');
  await PasswordReset.create({
    userId: user._id,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
  });

  const resetUrl = `${env.clientUrl}/reset-password?token=${rawToken}`;
  const mailResult = await sendEmail(
    user.email,
    'ATTENDIFY Password Reset',
    `<p>Hello ${user.firstName},</p><p>Click <a href="${resetUrl}">here</a> to reset your ATTENDIFY password. This link expires in 1 hour.</p>`
  );

  return {
    emailSent: mailResult.sent,
    configured: mailResult.configured,
    ...(env.nodeEnv !== 'production' ? { devResetToken: rawToken } : {}),
  };
}

export async function resetPassword(token: string, newPassword: string) {
  const tokenHash = hashToken(token);
  const resetDoc = await PasswordReset.findOne({ tokenHash, usedAt: null });
  if (!resetDoc || resetDoc.expiresAt < new Date()) {
    throw ApiError.badRequest('Invalid or expired password reset token');
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await User.updateOne({ _id: resetDoc.userId }, { $set: { passwordHash } });
  resetDoc.usedAt = new Date();
  await resetDoc.save();

  // Revoke all active refresh tokens
  await RefreshToken.updateMany(
    { userId: resetDoc.userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw ApiError.notFound('User not found');
  }
  const matches = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!matches) {
    throw ApiError.badRequest('Current password is incorrect');
  }
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();
}
