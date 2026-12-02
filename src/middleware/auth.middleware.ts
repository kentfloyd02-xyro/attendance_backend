import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { DEFAULT_ROLE_PERMISSIONS, RoleName } from '../config/permissions.js';
import { User } from '../modules/users/user.model.js';
import { Role } from '../modules/roles/role.model.js';
import { ApiError } from '../utils/apiError.js';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: RoleName;
  institutionId: string | null;
  permissions: string[];
  themePreference: 'dark' | 'light';
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      scopedInstitutionId?: string | null;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const cookieToken = req.cookies?.attendify_access_token;
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    const token = cookieToken || bearerToken;

    if (!token) {
      throw ApiError.unauthorized('Authentication required');
    }

    const decoded = jwt.verify(token, env.jwtAccessSecret) as { sub: string; role: RoleName };
    const user = await User.findOne({ _id: decoded.sub, isDeleted: false });
    if (!user) {
      throw ApiError.unauthorized('User account no longer exists');
    }
    if (user.status !== 'ACTIVE') {
      throw ApiError.forbidden(`Account is ${user.status.toLowerCase()}`);
    }

    let rolePermissions: string[] = DEFAULT_ROLE_PERMISSIONS[user.role] || [];
    if (user.roleId) {
      const roleDoc = await Role.findById(user.roleId).lean();
      if (roleDoc?.permissions?.length) {
        rolePermissions = roleDoc.permissions;
      }
    }

    const mergedPermissions = Array.from(new Set([...rolePermissions, ...(user.customPermissions || [])]));

    req.user = {
      id: String(user._id),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      institutionId: user.institutionId ? String(user.institutionId) : null,
      permissions: mergedPermissions,
      themePreference: user.themePreference || 'dark',
    };

    next();
  } catch (err) {
    if (err instanceof ApiError) {
      next(err);
    } else {
      next(ApiError.unauthorized('Invalid or expired access token'));
    }
  }
}
