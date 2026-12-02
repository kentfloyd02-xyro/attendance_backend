import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { authenticate } from '../../middleware/auth.middleware.js';
import { enforceInstitutionScope, requireAnyPermission, requirePermission } from '../../middleware/rbac.middleware.js';
import { uploadExcuseDocument } from '../../middleware/upload.middleware.js';
import { PERMISSIONS, ROLES } from '../../config/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { ExcuseSlip, ExcuseSlipReview } from './excuse.model.js';
import { Student } from '../students/student.model.js';
import { Teacher } from '../teachers/teacher.model.js';
import { AttendanceRecord } from '../attendance/attendance.model.js';
import { AttendanceSettings } from '../attendance-sessions/attendanceSession.model.js';
import { Notification } from '../notifications/notification.model.js';
import { recalculateDailySummary } from '../attendance/attendanceEngine.service.js';
import { recordAuditLog } from '../audit-logs/auditLog.service.js';
import { ApiError } from '../../utils/apiError.js';
import { env } from '../../config/env.js';

const router = Router();
router.use(authenticate, enforceInstitutionScope);

function requireInstId(req: Request): string {
  const instId = req.scopedInstitutionId;
  if (!instId) throw ApiError.badRequest('institutionId is required');
  return instId;
}

router.get(
  '/',
  requirePermission(PERMISSIONS.EXCUSES_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const filter: Record<string, unknown> = { institutionId };
    if (req.query.status) filter.status = req.query.status;

    if (req.user!.role === ROLES.STUDENT) {
      const student = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!student) throw ApiError.notFound('Student profile not found');
      filter.studentId = student._id;
    }

    const items = await ExcuseSlip.find(filter)
      .populate({
        path: 'studentId',
        populate: [
          { path: 'userId', select: 'firstName lastName email' },
          { path: 'sectionId', select: 'code name' },
        ],
      })
      .populate('subjectId', 'code name')
      .populate('reviewedBy', 'firstName lastName')
      .sort({ createdAt: -1 })
      .lean();

    return sendSuccess(res, items);
  })
);

router.post(
  '/',
  requirePermission(PERMISSIONS.EXCUSES_SUBMIT),
  uploadExcuseDocument.single('document'),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const student = await Student.findOne({ userId: req.user!.id, institutionId });
    if (!student) throw ApiError.notFound('Student profile not found');

    const { subjectId, date, reason, description, attendanceSessionId } = req.body;
    if (!subjectId || !date || !reason || !description) {
      throw ApiError.badRequest('subjectId, date, reason, and description are required');
    }

    const slip = await ExcuseSlip.create({
      institutionId,
      studentId: student._id,
      subjectId,
      attendanceSessionId: attendanceSessionId || null,
      date,
      reason,
      description,
      documentPath: req.file ? req.file.filename : undefined,
      documentOriginalName: req.file ? req.file.originalname : undefined,
      documentMimeType: req.file ? req.file.mimetype : undefined,
      status: 'PENDING',
    });

    return sendSuccess(res, slip, 'Excuse slip submitted', 201);
  })
);

// Protected file download (never expose uploads via public static URL)
router.get(
  '/:id/document',
  requirePermission(PERMISSIONS.EXCUSES_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const slip = await ExcuseSlip.findOne({ _id: req.params.id, institutionId });
    if (!slip || !slip.documentPath) throw ApiError.notFound('Supporting document not found');

    if (req.user!.role === ROLES.STUDENT) {
      const student = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!student || String(slip.studentId) !== String(student._id)) {
        throw ApiError.forbidden('You can only view your own excuse slip documents');
      }
    }

    const fullPath = path.resolve(process.cwd(), env.uploadDir, 'excuses', path.basename(slip.documentPath));
    if (!fs.existsSync(fullPath)) throw ApiError.notFound('File not found on disk');

    res.setHeader('Content-Type', slip.documentMimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${slip.documentOriginalName || 'document'}"`
    );
    return res.sendFile(fullPath);
  })
);

router.patch(
  '/:id/review',
  requireAnyPermission(PERMISSIONS.EXCUSES_REVIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const { status, reviewRemarks } = req.body;
    if (!['APPROVED', 'REJECTED'].includes(status)) {
      throw ApiError.badRequest('Status must be APPROVED or REJECTED');
    }

    if (req.user!.role === ROLES.TEACHER) {
      const settings = await AttendanceSettings.findOne({ institutionId }).lean();
      if (settings && !settings.allowTeacherExcuseReview) {
        throw ApiError.forbidden('Institutional policy disables teacher excuse slip review');
      }
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher) throw ApiError.forbidden('Teacher profile not found');
    }

    const slip = await ExcuseSlip.findOne({ _id: req.params.id, institutionId });
    if (!slip) throw ApiError.notFound('Excuse slip not found');

    const previousStatus = slip.status;
    slip.status = status;
    slip.reviewedBy = req.user!.id as unknown as typeof slip.reviewedBy;
    slip.reviewedAt = new Date();
    slip.reviewRemarks = reviewRemarks;
    await slip.save();

    await ExcuseSlipReview.create({
      institutionId,
      excuseSlipId: slip._id,
      reviewerId: req.user!.id,
      previousStatus,
      newStatus: status,
      remarks: reviewRemarks,
    });

    // If approved, update effectiveStatus to EXCUSED while preserving original status!
    if (status === 'APPROVED') {
      const recordFilter: Record<string, unknown> = {
        institutionId,
        studentId: slip.studentId,
        subjectId: slip.subjectId,
        date: slip.date,
      };
      if (slip.attendanceSessionId) {
        recordFilter.attendanceSessionId = slip.attendanceSessionId;
      }

      await AttendanceRecord.updateMany(recordFilter, {
        $set: {
          effectiveStatus: 'EXCUSED',
          excuseSlipId: slip._id,
        },
      });
      await recalculateDailySummary(institutionId, String(slip.studentId), slip.date);
    }

    const student = await Student.findById(slip.studentId).lean();
    if (student) {
      await Notification.create({
        institutionId,
        recipientUserId: student.userId,
        category: 'EXCUSE_UPDATE',
        title: `Excuse Slip ${status}`,
        message: `Your excuse slip for ${slip.date} was ${status.toLowerCase()}.${
          reviewRemarks ? ` Remarks: ${reviewRemarks}` : ''
        }`,
      });
    }

    await recordAuditLog({
      userId: req.user!.id,
      userEmail: req.user!.email,
      role: req.user!.role,
      institutionId,
      action: `EXCUSE_${status}`,
      module: 'EXCUSES',
      resourceId: String(slip._id),
      previousValues: { status: previousStatus },
      newValues: { status, reviewRemarks },
      req,
    });

    return sendSuccess(res, slip, `Excuse slip ${status.toLowerCase()}`);
  })
);

export default router;
