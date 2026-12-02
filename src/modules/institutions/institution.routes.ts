import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.middleware.js';
import { requirePermission, requireRole } from '../../middleware/rbac.middleware.js';
import { PERMISSIONS, ROLES } from '../../config/permissions.js';
import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess, parsePagination } from '../../utils/apiResponse.js';
import { Institution } from './institution.model.js';
import { User } from '../users/user.model.js';
import { Student } from '../students/student.model.js';
import { Teacher } from '../teachers/teacher.model.js';
import { ApiError } from '../../utils/apiError.js';
import { recordAuditLog } from '../audit-logs/auditLog.service.js';

const router = Router();

const institutionSchema = z.object({
  name: z.string().min(2),
  code: z.string().min(2).max(20),
  shortName: z.string().optional(),
  address: z.string().min(3),
  city: z.string().optional(),
  province: z.string().optional(),
  email: z.string().email(),
  phone: z.string().optional(),
  website: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']).optional(),
  subscriptionPlan: z.string().optional(),
});

router.use(authenticate);

// Super Admin global stats
router.get(
  '/stats/global',
  requireRole(ROLES.SUPER_ADMIN),
  asyncHandler(async (_req: Request, res: Response) => {
    const [
      totalInstitutions,
      activeInstitutions,
      totalUsers,
      totalStudents,
      totalTeachers,
      totalSchoolAdmins,
      recentInstitutions,
    ] = await Promise.all([
      Institution.countDocuments({ isDeleted: false }),
      Institution.countDocuments({ isDeleted: false, status: 'ACTIVE' }),
      User.countDocuments({ isDeleted: false }),
      Student.countDocuments({ isDeleted: false }),
      Teacher.countDocuments({ isDeleted: false }),
      User.countDocuments({ isDeleted: false, role: ROLES.SCHOOL_ADMIN }),
      Institution.find({ isDeleted: false }).sort({ createdAt: -1 }).limit(5).lean(),
    ]);

    return sendSuccess(res, {
      totalInstitutions,
      activeInstitutions,
      totalUsers,
      totalStudents,
      totalTeachers,
      totalSchoolAdmins,
      recentInstitutions,
    });
  })
);

router.get(
  '/',
  requirePermission(PERMISSIONS.INSTITUTIONS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { isDeleted: false };
    if (req.query.status) filter.status = req.query.status;
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search), 'i');
      filter.$or = [{ name: rx }, { code: rx }, { city: rx }];
    }

    const [items, total] = await Promise.all([
      Institution.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Institution.countDocuments(filter),
    ]);

    return sendSuccess(res, items, 'Institutions retrieved', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req: Request, res: Response) => {
    if (req.user?.role !== ROLES.SUPER_ADMIN && String(req.user?.institutionId) !== req.params.id) {
      throw ApiError.forbidden('Cross-institution access denied');
    }
    const inst = await Institution.findOne({ _id: req.params.id, isDeleted: false }).lean();
    if (!inst) throw ApiError.notFound('Institution not found');
    return sendSuccess(res, inst);
  })
);

router.post(
  '/',
  requirePermission(PERMISSIONS.INSTITUTIONS_CREATE),
  validate(institutionSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const inst = await Institution.create(req.body);
    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      role: req.user!.role,
      action: 'CREATE_INSTITUTION',
      module: 'INSTITUTIONS',
      resourceId: String(inst._id),
      newValues: req.body,
      req,
    });
    return sendSuccess(res, inst, 'Institution created', 201);
  })
);

router.patch(
  '/:id',
  requirePermission(PERMISSIONS.INSTITUTIONS_UPDATE),
  validate(institutionSchema.partial()),
  asyncHandler(async (req: Request, res: Response) => {
    const prev = await Institution.findById(req.params.id).lean();
    if (!prev) throw ApiError.notFound('Institution not found');
    const inst = await Institution.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true });
    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      role: req.user!.role,
      action: 'UPDATE_INSTITUTION',
      module: 'INSTITUTIONS',
      resourceId: String(req.params.id),
      previousValues: prev as unknown as Record<string, unknown>,
      newValues: req.body,
      req,
    });
    return sendSuccess(res, inst, 'Institution updated');
  })
);

router.delete(
  '/:id',
  requirePermission(PERMISSIONS.INSTITUTIONS_DELETE),
  asyncHandler(async (req: Request, res: Response) => {
    const inst = await Institution.findByIdAndUpdate(req.params.id, { $set: { isDeleted: true } }, { new: true });
    if (!inst) throw ApiError.notFound('Institution not found');
    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      role: req.user!.role,
      action: 'DELETE_INSTITUTION',
      module: 'INSTITUTIONS',
      resourceId: String(req.params.id),
      req,
    });
    return sendSuccess(res, null, 'Institution deactivated');
  })
);

export default router;
