import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.middleware.js';
import { enforceInstitutionScope, requireAnyPermission, requirePermission } from '../../middleware/rbac.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { PERMISSIONS, ROLES } from '../../config/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess, parsePagination } from '../../utils/apiResponse.js';
import { AttendanceSession } from '../attendance-sessions/attendanceSession.model.js';
import {
  AttendanceRecord,
  AttendanceCorrection,
  AttendanceDailySummary,
  AttendanceEvent,
  AttendanceDevice,
  TeacherAttendanceRecord,
} from './attendance.model.js';
import { Student } from '../students/student.model.js';
import { Teacher } from '../teachers/teacher.model.js';
import { TeachingAssignment, SubjectEnrollment } from '../enrollments/enrollment.model.js';
import {
  createAttendanceSession,
  processScan,
  markOrCorrectAttendance,
  processAutomaticAbsences,
  recalculateDailySummary,
  getOrCreateAttendanceSettings,
} from './attendanceEngine.service.js';
import { rfidAdapter } from '../scanning/rfidAdapter.js';
import { ApiError } from '../../utils/apiError.js';

const router = Router();
router.use(authenticate, enforceInstitutionScope);

function requireInstId(req: Request): string {
  const instId = req.scopedInstitutionId;
  if (!instId) throw ApiError.badRequest('institutionId is required');
  return instId;
}

const createSessionSchema = z.object({
  academicYearId: z.string(),
  semesterId: z.string(),
  subjectId: z.string(),
  sectionId: z.string(),
  teacherId: z.string().optional(),
  classScheduleId: z.string().optional().nullable(),
  roomId: z.string().optional().nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  status: z.enum(['SCHEDULED', 'OPEN']).optional(),
});

const scanSchema = z.object({
  sessionId: z.string(),
  identifier: z.string().min(3),
  direction: z.enum(['TIME_IN', 'TIME_OUT']).default('TIME_IN'),
});

const manualAttendanceSchema = z.object({
  sessionId: z.string(),
  studentId: z.string(),
  status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']),
  timeIn: z.string().datetime().nullable().optional(),
  timeOut: z.string().datetime().nullable().optional(),
  remarks: z.string().optional(),
  reason: z.string().optional(),
});

// ATTENDANCE SESSIONS
router.get(
  '/sessions',
  requireAnyPermission(PERMISSIONS.ATTENDANCE_VIEW, PERMISSIONS.ATTENDANCE_VIEW_OWN),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const filter: Record<string, unknown> = { institutionId };
    if (req.query.date) filter.date = req.query.date;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.subjectId) filter.subjectId = req.query.subjectId;
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;

    if (req.user!.role === ROLES.TEACHER) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher) throw ApiError.notFound('Teacher profile not found');
      filter.teacherId = teacher._id;
    } else if (req.user!.role === ROLES.STUDENT) {
      const student = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!student) throw ApiError.notFound('Student profile not found');
      filter.sectionId = student.sectionId;
    }

    const sessions = await AttendanceSession.find(filter)
      .populate('subjectId', 'code name')
      .populate('sectionId', 'code name')
      .populate('roomId', 'code name')
      .populate({ path: 'teacherId', populate: { path: 'userId', select: 'firstName lastName' } })
      .sort({ date: -1, startTime: -1 })
      .lean();

    return sendSuccess(res, sessions);
  })
);

router.post(
  '/sessions',
  requirePermission(PERMISSIONS.ATTENDANCE_SESSIONS_MANAGE),
  validate(createSessionSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    let teacherId = req.body.teacherId;

    if (req.user!.role === ROLES.TEACHER) {
      const settings = await getOrCreateAttendanceSettings(institutionId);
      if (!settings.allowTeacherSessionCreation) {
        throw ApiError.forbidden('Institutional policy disables teacher session creation');
      }
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher) throw ApiError.notFound('Teacher profile not found');

      const assigned = await TeachingAssignment.findOne({
        institutionId,
        teacherId: teacher._id,
        subjectId: req.body.subjectId,
        sectionId: req.body.sectionId,
        isActive: true,
      });
      if (!assigned) {
        throw ApiError.forbidden('You can only create sessions for your assigned subjects and sections');
      }
      teacherId = String(teacher._id);
    }

    if (!teacherId) throw ApiError.badRequest('teacherId is required');

    const session = await createAttendanceSession({
      institutionId,
      academicYearId: req.body.academicYearId,
      semesterId: req.body.semesterId,
      subjectId: req.body.subjectId,
      sectionId: req.body.sectionId,
      teacherId,
      classScheduleId: req.body.classScheduleId,
      roomId: req.body.roomId,
      date: req.body.date,
      startTime: new Date(req.body.startTime),
      endTime: new Date(req.body.endTime),
      status: req.body.status,
      createdBy: req.user!.id,
    });

    return sendSuccess(res, session, 'Attendance session created', 201);
  })
);

router.patch(
  '/sessions/:id/status',
  requirePermission(PERMISSIONS.ATTENDANCE_SESSIONS_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const { status } = req.body;
    const session = await AttendanceSession.findOne({ _id: req.params.id, institutionId });
    if (!session) throw ApiError.notFound('Session not found');

    if (req.user!.role === ROLES.TEACHER) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher || String(session.teacherId) !== String(teacher._id)) {
        throw ApiError.forbidden('You cannot modify another teacher’s session');
      }
    }

    session.status = status;
    await session.save();
    return sendSuccess(res, session, 'Session status updated');
  })
);

router.post(
  '/sessions/:id/process-absences',
  requirePermission(PERMISSIONS.ATTENDANCE_SESSIONS_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const result = await processAutomaticAbsences(institutionId, String(req.params.id), req.user!.id);
    return sendSuccess(res, result, 'Automatic absence detection completed');
  })
);

// Session roster (enrolled students + their current record for this session)
router.get(
  '/sessions/:id/roster',
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const session = await AttendanceSession.findOne({ _id: req.params.id, institutionId }).lean();
    if (!session) throw ApiError.notFound('Session not found');

    if (req.user!.role === ROLES.TEACHER) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher || String(session.teacherId) !== String(teacher._id)) {
        throw ApiError.forbidden('Access denied to unassigned class roster');
      }
    }

    const [enrolled, records] = await Promise.all([
      SubjectEnrollment.find({
        institutionId,
        subjectId: session.subjectId,
        sectionId: session.sectionId,
        status: 'ENROLLED',
      })
        .populate({
          path: 'studentId',
          populate: { path: 'userId', select: 'firstName lastName email' },
        })
        .lean(),
      AttendanceRecord.find({ attendanceSessionId: session._id }).lean(),
    ]);

    const recordMap = new Map(records.map((r) => [String(r.studentId), r]));
    const roster = enrolled.map((e) => ({
      student: e.studentId,
      record: recordMap.get(String((e.studentId as { _id: unknown })._id)) || null,
    }));

    return sendSuccess(res, { session, roster });
  })
);

// QR & RFID SCANNING
router.post(
  '/scanning/qr',
  requirePermission(PERMISSIONS.ATTENDANCE_SCAN),
  validate(scanSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const result = await processScan({
      institutionId,
      sessionId: req.body.sessionId,
      identifier: req.body.identifier,
      identifierType: 'QR',
      direction: req.body.direction,
      actorUserId: req.user!.id,
    });
    return sendSuccess(res, result, `QR ${result.direction} recorded as ${result.status}`);
  })
);

router.post(
  '/scanning/rfid',
  requirePermission(PERMISSIONS.ATTENDANCE_SCAN),
  validate(scanSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const readers = await rfidAdapter.getReaderStatus(institutionId);
    const connected = readers.some((r) => r.status === 'CONNECTED');
    if (!connected) {
      throw ApiError.badRequest(
        'No physical RFID reader is connected. Connect a supported RFID reader before submitting RFID scans.'
      );
    }
    const result = await processScan({
      institutionId,
      sessionId: req.body.sessionId,
      identifier: req.body.identifier,
      identifierType: 'RFID',
      direction: req.body.direction,
      actorUserId: req.user!.id,
    });
    return sendSuccess(res, result, `RFID ${result.direction} recorded as ${result.status}`);
  })
);

router.get(
  '/scanning/devices',
  requireAnyPermission(PERMISSIONS.ATTENDANCE_SCAN, PERMISSIONS.ATTENDANCE_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const devices = await AttendanceDevice.find({ institutionId }).lean();
    const rfidStatus = await rfidAdapter.getReaderStatus(institutionId);
    const recentEvents = await AttendanceEvent.find({ institutionId })
      .populate({ path: 'studentId', populate: { path: 'userId', select: 'firstName lastName' } })
      .sort({ occurredAt: -1 })
      .limit(15)
      .lean();
    return sendSuccess(res, { devices, rfidStatus, recentEvents });
  })
);

// MANUAL ATTENDANCE & CORRECTIONS
router.post(
  '/manual',
  requireAnyPermission(PERMISSIONS.ATTENDANCE_CREATE, PERMISSIONS.ATTENDANCE_UPDATE),
  validate(manualAttendanceSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);

    if (req.user!.role === ROLES.TEACHER) {
      const session = await AttendanceSession.findOne({ _id: req.body.sessionId, institutionId }).lean();
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!session || !teacher || String(session.teacherId) !== String(teacher._id)) {
        throw ApiError.forbidden('You can only mark attendance for your assigned sessions');
      }
    }

    const record = await markOrCorrectAttendance({
      institutionId,
      sessionId: req.body.sessionId,
      studentId: req.body.studentId,
      status: req.body.status,
      timeIn: req.body.timeIn ? new Date(req.body.timeIn) : undefined,
      timeOut: req.body.timeOut ? new Date(req.body.timeOut) : undefined,
      remarks: req.body.remarks,
      reason: req.body.reason,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
    });

    return sendSuccess(res, record, 'Attendance saved');
  })
);

router.get(
  '/corrections',
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const items = await AttendanceCorrection.find({ institutionId })
      .populate({ path: 'studentId', populate: { path: 'userId', select: 'firstName lastName' } })
      .populate('correctedBy', 'firstName lastName email')
      .sort({ correctedAt: -1 })
      .limit(50)
      .lean();
    return sendSuccess(res, items);
  })
);

// ATTENDANCE RECORDS (List for Admins & Teachers)
router.get(
  '/records',
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    if (req.user!.role === ROLES.STUDENT) {
      throw ApiError.forbidden('Use /attendance/my-records to view your own attendance');
    }

    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { institutionId };
    if (req.query.date) filter.date = req.query.date;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.subjectId) filter.subjectId = req.query.subjectId;
    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.studentId) filter.studentId = req.query.studentId;

    if (req.user!.role === ROLES.TEACHER) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher) throw ApiError.notFound('Teacher profile not found');
      filter.teacherId = teacher._id;
    }

    const [items, total] = await Promise.all([
      AttendanceRecord.find(filter)
        .populate({
          path: 'studentId',
          populate: [
            { path: 'userId', select: 'firstName lastName email' },
            { path: 'programId', select: 'code' },
            { path: 'yearLevelId', select: 'name' },
          ],
        })
        .populate('subjectId', 'code name')
        .populate('sectionId', 'code name')
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AttendanceRecord.countDocuments(filter),
    ]);

    return sendSuccess(res, items, 'Attendance records retrieved', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  })
);

// STUDENT SELF-SERVICE ATTENDANCE
router.get(
  '/my-records',
  requirePermission(PERMISSIONS.ATTENDANCE_VIEW_OWN),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const student = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
    if (!student) throw ApiError.notFound('Student profile not found');

    const filter: Record<string, unknown> = { institutionId, studentId: student._id };
    if (req.query.subjectId) filter.subjectId = req.query.subjectId;
    if (req.query.status) filter.status = req.query.status;

    const records = await AttendanceRecord.find(filter)
      .populate('subjectId', 'code name')
      .populate({ path: 'teacherId', populate: { path: 'userId', select: 'firstName lastName' } })
      .sort({ date: -1, createdAt: -1 })
      .lean();

    const todayStr = new Date().toISOString().slice(0, 10);
    const dailySummary = await recalculateDailySummary(institutionId, String(student._id), todayStr);

    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    for (const r of records) {
      const s = r.effectiveStatus || r.status;
      if (s === 'PRESENT') present++;
      else if (s === 'LATE') late++;
      else if (s === 'ABSENT') absent++;
      else if (s === 'EXCUSED') excused++;
    }
    const total = present + late + absent + excused;
    const overallPercentage = total > 0 ? Math.round(((present + late + excused) / total) * 100) : 100;

    return sendSuccess(res, {
      records,
      dailySummary,
      stats: { present, late, absent, excused, total, overallPercentage },
    });
  })
);

router.get(
  '/daily-summary/:studentId',
  requireAnyPermission(PERMISSIONS.ATTENDANCE_VIEW, PERMISSIONS.ATTENDANCE_VIEW_OWN),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    if (req.user!.role === ROLES.STUDENT) {
      const me = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!me || String(me._id) !== req.params.studentId) {
        throw ApiError.forbidden('Students can only view their own daily summary');
      }
    }
    const date = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const summary = await recalculateDailySummary(institutionId, String(req.params.studentId), date);
    return sendSuccess(res, summary);
  })
);

// TEACHER ATTENDANCE (kept strictly separate from student attendance)
router.get(
  '/teacher-attendance',
  requirePermission(PERMISSIONS.TEACHER_ATTENDANCE_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const filter: Record<string, unknown> = { institutionId };
    if (req.query.date) filter.date = req.query.date;
    const items = await TeacherAttendanceRecord.find(filter)
      .populate({
        path: 'teacherId',
        populate: [
          { path: 'userId', select: 'firstName lastName email' },
          { path: 'departmentId', select: 'code name' },
        ],
      })
      .sort({ date: -1 })
      .lean();
    return sendSuccess(res, items);
  })
);

router.post(
  '/teacher-attendance',
  requirePermission(PERMISSIONS.TEACHER_ATTENDANCE_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const { teacherId, date, status, timeIn, timeOut, remarks } = req.body;
    const rec = await TeacherAttendanceRecord.findOneAndUpdate(
      { institutionId, teacherId, date },
      {
        $set: {
          status,
          timeIn: timeIn ? new Date(timeIn) : new Date(),
          timeOut: timeOut ? new Date(timeOut) : null,
          remarks,
          recordedBy: req.user!.id,
        },
      },
      { upsert: true, new: true }
    );
    return sendSuccess(res, rec, 'Teacher attendance recorded', 201);
  })
);

export default router;
