import { Request, Response, NextFunction } from 'express';
import { PermissionCode, ROLES, RoleName } from '../config/permissions.js';
import { ApiError } from '../utils/apiError.js';

export function requirePermission(...requiredPermissions: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required'));
    }

    const hasAll = requiredPermissions.every((perm) => req.user!.permissions.includes(perm));
    if (!hasAll) {
      return next(ApiError.forbidden('Insufficient permissions for this resource'));
    }

    return next();
  };
}

export function requireAnyPermission(...requiredPermissions: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required'));
    }

    const hasAny = requiredPermissions.some((perm) => req.user!.permissions.includes(perm));
    if (!hasAny) {
      return next(ApiError.forbidden('Insufficient permissions for this resource'));
    }

    return next();
  };
}

export function requireRole(...roles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized('Authentication required'));
    }

    if (!roles.includes(req.user.role)) {
      return next(ApiError.forbidden('Your role is not authorized for this action'));
    }

    return next();
  };
}

/**
 * Enforces institution-level data isolation:
 * - SUPER_ADMIN is not restricted to a single institution (may pass optional ?institutionId= filter).
 * - All other roles are strictly bound to their own req.user.institutionId.
 * - If a client supplies institutionId in query/params/body that differs from their own, return 403.
 */
export function enforceInstitutionScope(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) {
    return next(ApiError.unauthorized('Authentication required'));
  }

  if (req.user.role === ROLES.SUPER_ADMIN) {
    const requestedInst =
      (req.query.institutionId as string) ||
      (req.body?.institutionId as string) ||
      (req.params?.institutionId as string) ||
      null;
    req.scopedInstitutionId = requestedInst;
    return next();
  }

  if (!req.user.institutionId) {
    return next(ApiError.forbidden('User is not assigned to an institution'));
  }

  const candidateIds = [
    req.query?.institutionId,
    req.body?.institutionId,
    req.params?.institutionId,
  ].filter(Boolean) as string[];

  for (const cid of candidateIds) {
    if (String(cid) !== String(req.user.institutionId)) {
      return next(ApiError.forbidden('Cross-institution data access is prohibited'));
    }
  }

  req.scopedInstitutionId = req.user.institutionId;
  return next();
}
