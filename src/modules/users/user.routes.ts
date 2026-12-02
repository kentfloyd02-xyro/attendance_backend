import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.middleware.js';
import { enforceInstitutionScope, requirePermission } from '../../middleware/rbac.middleware.js';
import { PERMISSIONS, ROLES } from '../../config/permissions.js';
import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess, parsePagination } from '../../utils/apiResponse.js';
import { User } from './user.model.js';
import { Role } from '../roles/role.model.js';
import { Permission } from '../permissions/permission.model.js';
import { ApiError } from '../../utils/apiError.js';
import { recordAuditLog } from '../audit-logs/auditLog.service.js';

const router = Router();
router.use(authenticate, enforceInstitutionScope);

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  middleName: z.string().optional(),
  role: z.enum(['SUPER_ADMIN', 'SCHOOL_ADMIN', 'ADMIN', 'TEACHER', 'STUDENT']),
  institutionId: z.string().nullable().optional(),
  phone: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
});

const updateUserSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  middleName: z.string().optional(),
  phone: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  customPermissions: z.array(z.string()).optional(),
});

router.get(
  '/',
  requirePermission(PERMISSIONS.USERS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { isDeleted: false };

    if (req.scopedInstitutionId) {
      filter.institutionId = req.scopedInstitutionId;
    }
    if (req.query.role) filter.role = req.query.role;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search), 'i');
      filter.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }];
    }

    const [items, total] = await Promise.all([
      User.find(filter)
        .populate('institutionId', 'name code')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    return sendSuccess(res, items, 'Users retrieved', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  })
);

router.post(
  '/',
  requirePermission(PERMISSIONS.USERS_CREATE),
  validate(createUserSchema),
  asyncHandler(async (req: Request, res: Response) => {
    // Non-Super Admins cannot create SUPER_ADMIN or users in another institution
    if (req.user!.role !== ROLES.SUPER_ADMIN && req.body.role === ROLES.SUPER_ADMIN) {
      throw ApiError.forbidden('Only Super Admin can create Super Admin accounts');
    }

    const targetInstitutionId =
      req.user!.role === ROLES.SUPER_ADMIN ? req.body.institutionId || null : req.scopedInstitutionId;

    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const roleDoc = await Role.findOne({ name: req.body.role, institutionId: null });

    const created = await User.create({
      email: req.body.email.toLowerCase(),
      passwordHash,
      firstName: req.body.firstName,
      lastName: req.body.lastName,
      middleName: req.body.middleName,
      role: req.body.role,
      roleId: roleDoc?._id,
      institutionId: targetInstitutionId,
      phone: req.body.phone,
      status: req.body.status || 'ACTIVE',
    });

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      role: req.user!.role,
      institutionId: targetInstitutionId,
      action: 'CREATE_USER',
      module: 'USERS',
      resourceId: String(created._id),
      newValues: { email: created.email, role: created.role },
      req,
    });

    return sendSuccess(res, created, 'User created', 201);
  })
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.USERS_UPDATE),
  validate(updateUserSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const existing = await User.findOne({ _id: req.params.id, isDeleted: false });
    if (!existing) throw ApiError.notFound('User not found');

    if (
      req.user!.role !== ROLES.SUPER_ADMIN &&
      String(existing.institutionId) !== String(req.scopedInstitutionId)
    ) {
      throw ApiError.forbidden('Cross-institution user modification denied');
    }

    const updated = await User.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true });
    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      role: req.user!.role,
      institutionId: req.scopedInstitutionId,
      action: 'UPDATE_USER',
      module: 'USERS',
      resourceId: String(req.params.id),
      newValues: req.body,
      req,
    });
    return sendSuccess(res, updated, 'User updated');
  })
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.USERS_DELETE),
  asyncHandler(async (req: Request, res: Response) => {
    const existing = await User.findOne({ _id: req.params.id, isDeleted: false });
    if (!existing) throw ApiError.notFound('User not found');
    if (
      req.user!.role !== ROLES.SUPER_ADMIN &&
      String(existing.institutionId) !== String(req.scopedInstitutionId)
    ) {
      throw ApiError.forbidden('Cross-institution user deletion denied');
    }
    existing.isDeleted = true;
    existing.status = 'INACTIVE';
    await existing.save();
    return sendSuccess(res, null, 'User deactivated');
  })
);

// Roles & Permissions endpoints
router.get(
  '/meta/roles',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const filter = req.scopedInstitutionId
      ? { $or: [{ institutionId: null }, { institutionId: req.scopedInstitutionId }] }
      : {};
    const roles = await Role.find(filter).sort({ isSystem: -1, name: 1 }).lean();
    const permissions = await Permission.find().sort({ module: 1, code: 1 }).lean();
    return sendSuccess(res, { roles, permissions });
  })
);

router.patch(
  '/meta/roles/:roleId',
  requirePermission(PERMISSIONS.ROLES_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const { permissions, displayName, description } = req.body;
    const role = await Role.findById(req.params.roleId);
    if (!role) throw ApiError.notFound('Role not found');
    if (role.isSystem && req.user!.role !== ROLES.SUPER_ADMIN) {
      throw ApiError.forbidden('Only Super Admin can modify system roles');
    }
    if (Array.isArray(permissions)) role.permissions = permissions;
    if (displayName) role.displayName = displayName;
    if (description !== undefined) role.description = description;
    await role.save();
    return sendSuccess(res, role, 'Role updated');
  })
);

export default router;
