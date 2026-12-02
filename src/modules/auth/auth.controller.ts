import { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { User } from '../users/user.model.js';
import { LoginHistory } from './auth.model.js';
import {
  loginUser,
  rotateRefreshToken,
  logoutUser,
  requestPasswordReset,
  resetPassword,
  changePassword,
  serializeUser,
} from './auth.service.js';
import { ApiError } from '../../utils/apiError.js';

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie('attendify_access_token', accessToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    maxAge: 15 * 60 * 1000,
    path: '/',
  });
  res.cookie('attendify_refresh_token', refreshToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  });
}

function clearAuthCookies(res: Response) {
  res.clearCookie('attendify_access_token', { path: '/' });
  res.clearCookie('attendify_refresh_token', { path: '/api/v1/auth' });
}

export const login = asyncHandler(async (req: Request, res: Response) => {
  const { email, password } = req.body;
  const result = await loginUser(email, password, req);
  setAuthCookies(res, result.accessToken, result.refreshToken);
  return sendSuccess(res, { user: result.user }, 'Login successful');
});

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const rawToken = req.cookies?.attendify_refresh_token || req.body?.refreshToken;
  const result = await rotateRefreshToken(rawToken, req);
  setAuthCookies(res, result.accessToken, result.refreshToken);
  return sendSuccess(res, { user: result.user }, 'Session refreshed');
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const rawToken = req.cookies?.attendify_refresh_token;
  await logoutUser(rawToken, req.user?.id, req);
  clearAuthCookies(res);
  return sendSuccess(res, null, 'Logged out successfully');
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();
  const user = await User.findById(req.user.id);
  if (!user) throw ApiError.notFound('User not found');
  return sendSuccess(res, serializeUser(user, req.user.permissions));
});

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();
  const allowedFields: Record<string, unknown> = {};
  for (const key of ['firstName', 'lastName', 'middleName', 'phone', 'themePreference']) {
    if (req.body[key] !== undefined) allowedFields[key] = req.body[key];
  }
  const user = await User.findByIdAndUpdate(req.user.id, { $set: allowedFields }, { new: true });
  if (!user) throw ApiError.notFound('User not found');
  return sendSuccess(res, serializeUser(user, req.user.permissions), 'Profile updated');
});

export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  const result = await requestPasswordReset(req.body.email);
  return sendSuccess(res, result, 'Password reset processed');
});

export const resetPasswordHandler = asyncHandler(async (req: Request, res: Response) => {
  await resetPassword(req.body.token, req.body.newPassword);
  return sendSuccess(res, null, 'Password has been reset successfully');
});

export const changePasswordHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();
  await changePassword(req.user.id, req.body.currentPassword, req.body.newPassword);
  return sendSuccess(res, null, 'Password updated successfully');
});

export const getLoginHistory = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw ApiError.unauthorized();
  const filter = req.user.role === 'SUPER_ADMIN' && req.query.all === 'true' ? {} : { userId: req.user.id };
  const logs = await LoginHistory.find(filter).sort({ createdAt: -1 }).limit(50).lean();
  return sendSuccess(res, logs);
});
