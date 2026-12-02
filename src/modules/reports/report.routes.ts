import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import * as XLSX from 'xlsx';
import { authenticate } from '../../middleware/auth.middleware.js';
import { enforceInstitutionScope, requireAnyPermission, requirePermission } from '../../middleware/rbac.middleware.js';
import { PERMISSIONS, ROLES } from '../../config/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess, parsePagination } from '../../utils/apiResponse.js';
import { AttendanceRecord } from '../attendance/attendance.model.js';
import { Student } from '../students/student.model.js';
import { Teacher } from '../teachers/teacher.model.js';
import { AwardType, StudentAward } from '../awards/award.model.js';
import { AcademicYear, Semester } from '../academics/academicTerm.model.js';
import { AuditLog, ReportExport } from '../audit-logs/auditLog.model.js';
import { ApiError } from '../../utils/apiError.js';

const router = Router();
router.use(authenticate, enforceInstitutionScope);

function buildAttendanceFilter(req: Request) {
  const filter: Record<string, unknown> = {};
  if (req.scopedInstitutionId) filter.institutionId = req.scopedInstitutionId;
  if (req.query.startDate || req.query.endDate) {
    filter.date = {};
    if (req.query.startDate) (filter.date as Record<string, string>).$gte = String(req.query.startDate);
    if (req.query.endDate) (filter.date as Record<string, string>).$lte = String(req.query.endDate);
  } else if (req.query.date) {
    filter.date = String(req.query.date);
  }
  if (req.query.subjectId) filter.subjectId = req.query.subjectId;
  if (req.query.sectionId) filter.sectionId = req.query.sectionId;
  if (req.query.status) filter.status = req.query.status;
  return filter;
}

// Analytics summary for Admin / School Admin / Teacher dashboards
router.get(
  '/analytics',
  requirePermission(PERMISSIONS.REPORTS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const instId = req.scopedInstitutionId;
    const match: Record<string, unknown> = {};
    if (instId) match.institutionId = new mongoose.Types.ObjectId(instId);

    if (req.user!.role === ROLES.TEACHER && instId) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId: instId }).lean();
      if (teacher) match.teacherId = teacher._id;
    }

    const todayStr = new Date().toISOString().slice(0, 10);

    const [todayBreakdown, byDateTrend, totalStudents] = await Promise.all([
      AttendanceRecord.aggregate([
        { $match: { ...match, date: todayStr } },
        { $group: { _id: { $ifNull: ['$effectiveStatus', '$status'] }, count: { $sum: 1 } } },
      ]),
      AttendanceRecord.aggregate([
        { $match: match },
        {
          $group: {
            _id: '$date',
            present: {
              $sum: { $cond: [{ $eq: [{ $ifNull: ['$effectiveStatus', '$status'] }, 'PRESENT'] }, 1, 0] },
            },
            late: {
              $sum: { $cond: [{ $eq: [{ $ifNull: ['$effectiveStatus', '$status'] }, 'LATE'] }, 1, 0] },
            },
            absent: {
              $sum: { $cond: [{ $eq: [{ $ifNull: ['$effectiveStatus', '$status'] }, 'ABSENT'] }, 1, 0] },
            },
            excused: {
              $sum: { $cond: [{ $eq: [{ $ifNull: ['$effectiveStatus', '$status'] }, 'EXCUSED'] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 14 },
      ]),
      instId ? Student.countDocuments({ institutionId: instId, isDeleted: false }) : Student.countDocuments({ isDeleted: false }),
    ]);

    const todayCounts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
    for (const row of todayBreakdown) {
      if (row._id in todayCounts) {
        todayCounts[row._id as keyof typeof todayCounts] = row.count;
      }
    }

    return sendSuccess(res, {
      today: todayCounts,
      totalStudents,
      trend: byDateTrend.map((t) => ({ date: t._id, ...t })),
    });
  })
);

// CSV & Excel Export
router.get(
  '/export',
  requirePermission(PERMISSIONS.REPORTS_EXPORT),
  asyncHandler(async (req: Request, res: Response) => {
    const format = String(req.query.format || 'CSV').toUpperCase();
    if (!['CSV', 'XLSX'].includes(format)) {
      throw ApiError.badRequest('Format must be CSV or XLSX');
    }

    const filter = buildAttendanceFilter(req);
    if (req.user!.role === ROLES.TEACHER && req.scopedInstitutionId) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId: req.scopedInstitutionId }).lean();
      if (teacher) filter.teacherId = teacher._id;
    }

    const records = await AttendanceRecord.find(filter)
      .populate({
        path: 'studentId',
        populate: [
          { path: 'userId', select: 'firstName lastName email' },
          { path: 'programId', select: 'code' },
        ],
      })
      .populate('subjectId', 'code name')
      .populate('sectionId', 'code name')
      .sort({ date: -1 })
      .lean();

    const rows = records.map((r) => {
      const stu = r.studentId as unknown as {
        studentNumber?: string;
        userId?: { firstName?: string; lastName?: string };
        programId?: { code?: string };
      };
      const sub = r.subjectId as unknown as { code?: string; name?: string };
      const sec = r.sectionId as unknown as { code?: string };
      return {
        Date: r.date,
        StudentNumber: stu?.studentNumber || '',
        StudentName: `${stu?.userId?.firstName || ''} ${stu?.userId?.lastName || ''}`.trim(),
        Program: stu?.programId?.code || '',
        Section: sec?.code || '',
        SubjectCode: sub?.code || '',
        SubjectName: sub?.name || '',
        Status: r.effectiveStatus || r.status,
        OriginalStatus: r.status,
        Method: r.method,
        TimeIn: r.timeIn ? new Date(r.timeIn).toISOString() : '',
        TimeOut: r.timeOut ? new Date(r.timeOut).toISOString() : '',
      };
    });

    await ReportExport.create({
      institutionId: req.scopedInstitutionId || null,
      exportedBy: req.user!.id,
      reportType: 'ATTENDANCE',
      format: format as 'CSV' | 'XLSX',
      filters: filter,
      rowCount: rows.length,
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Attendance');

    if (format === 'CSV') {
      const csv = XLSX.utils.sheet_to_csv(worksheet);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="attendify-report.csv"');
      return res.send(csv);
    }

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="attendify-report.xlsx"');
    return res.send(buffer);
  })
);

// PERFECT ATTENDANCE AWARDS
router.get(
  '/awards',
  requirePermission(PERMISSIONS.AWARDS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = req.scopedInstitutionId;
    if (!institutionId) throw ApiError.badRequest('institutionId is required');

    const awardTypes = await AwardType.find({ institutionId }).lean();
    const filter: Record<string, unknown> = { institutionId };
    if (req.user!.role === ROLES.STUDENT) {
      const student = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!student) throw ApiError.notFound('Student profile not found');
      filter.studentId = student._id;
    }

    const awards = await StudentAward.find(filter)
      .populate({ path: 'studentId', populate: { path: 'userId', select: 'firstName lastName' } })
      .populate('awardTypeId', 'code name period')
      .sort({ issuedAt: -1 })
      .lean();

    return sendSuccess(res, { awardTypes, awards });
  })
);

router.post(
  '/awards/evaluate',
  requirePermission(PERMISSIONS.AWARDS_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = req.scopedInstitutionId;
    if (!institutionId) throw ApiError.badRequest('institutionId is required');

    const { awardTypeId, periodKey } = req.body;
    const awardType = await AwardType.findOne({ _id: awardTypeId, institutionId });
    if (!awardType) throw ApiError.notFound('Award type not found');

    const ay = await AcademicYear.findOne({ institutionId, isCurrent: true });
    const sem = await Semester.findOne({ institutionId, isCurrent: true });
    if (!ay) throw ApiError.badRequest('No active academic year found');

    const students = await Student.find({ institutionId, isDeleted: false, status: 'ENROLLED' }).lean();
    const issued = [];

    for (const student of students) {
      const records = await AttendanceRecord.find({ institutionId, studentId: student._id }).lean();
      if (records.length === 0) continue;

      let qualifying = 0;
      for (const r of records) {
        const eff = r.effectiveStatus || r.status;
        if (eff === 'PRESENT') qualifying++;
        else if (eff === 'LATE' && !awardType.allowLate) continue;
        else if (eff === 'LATE' && awardType.allowLate) qualifying++;
        else if (eff === 'EXCUSED' && awardType.allowExcused) qualifying++;
      }

      const rate = Math.round((qualifying / records.length) * 100);
      if (rate >= awardType.minAttendanceRate) {
        try {
          const aw = await StudentAward.create({
            institutionId,
            studentId: student._id,
            awardTypeId: awardType._id,
            academicYearId: ay._id,
            semesterId: sem?._id || null,
            periodKey: periodKey || new Date().toISOString().slice(0, 7),
            attendanceRate: rate,
            issuedBy: req.user!.id,
          });
          issued.push(aw);
        } catch {
          // Duplicate award prevented by compound unique index
        }
      }
    }

    return sendSuccess(res, { issuedCount: issued.length, issued }, 'Award evaluation completed');
  })
);

// AUDIT LOGS
router.get(
  '/audit-logs',
  requireAnyPermission(PERMISSIONS.AUDIT_LOGS_VIEW, PERMISSIONS.SECURITY_EVENTS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {};
    if (req.scopedInstitutionId) filter.institutionId = req.scopedInstitutionId;
    if (req.query.module) filter.module = req.query.module;

    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AuditLog.countDocuments(filter),
    ]);

    return sendSuccess(res, items, 'Audit logs retrieved', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  })
);

export default router;
