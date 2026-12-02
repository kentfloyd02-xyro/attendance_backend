import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { authenticate } from '../../middleware/auth.middleware.js';
import { enforceInstitutionScope, requirePermission } from '../../middleware/rbac.middleware.js';
import { PERMISSIONS, ROLES } from '../../config/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess, parsePagination } from '../../utils/apiResponse.js';
import { User } from '../users/user.model.js';
import { Student } from '../students/student.model.js';
import { Teacher } from '../teachers/teacher.model.js';
import { Enrollment, SubjectEnrollment, TeachingAssignment } from '../enrollments/enrollment.model.js';
import { ClassSchedule } from '../schedules/schedule.model.js';
import { AcademicYear, Semester } from './academicTerm.model.js';
import { ApiError } from '../../utils/apiError.js';
import { env } from '../../config/env.js';

const router = Router();
router.use(authenticate, enforceInstitutionScope);

function requireInstId(req: Request): string {
  const instId = req.scopedInstitutionId;
  if (!instId) throw ApiError.badRequest('institutionId is required');
  return instId;
}

// STUDENTS
router.get(
  '/students',
  requirePermission(PERMISSIONS.STUDENTS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    // Students cannot list other students
    if (req.user!.role === ROLES.STUDENT) {
      throw ApiError.forbidden('Students cannot access other students’ records');
    }

    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { institutionId, isDeleted: false };

    if (req.query.sectionId) filter.sectionId = req.query.sectionId;
    if (req.query.programId) filter.programId = req.query.programId;
    if (req.query.yearLevelId) filter.yearLevelId = req.query.yearLevelId;

    // Teachers can only view students in their assigned sections
    if (req.user!.role === ROLES.TEACHER) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher) throw ApiError.forbidden('Teacher profile not found');
      const assignments = await TeachingAssignment.find({ teacherId: teacher._id, isActive: true }).lean();
      const allowedSectionIds = assignments.map((a) => a.sectionId);
      filter.sectionId = req.query.sectionId
        ? allowedSectionIds.some((id) => String(id) === String(req.query.sectionId))
          ? req.query.sectionId
          : null
        : { $in: allowedSectionIds };
    }

    const [items, total] = await Promise.all([
      Student.find(filter)
        .populate('userId', 'firstName lastName email status phone')
        .populate('programId', 'code name')
        .populate('departmentId', 'code name')
        .populate('yearLevelId', 'name levelNumber')
        .populate('sectionId', 'code name')
        .sort({ studentNumber: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Student.countDocuments(filter),
    ]);

    return sendSuccess(res, items, 'Students retrieved', 200, {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  })
);

router.get(
  '/students/me',
  asyncHandler(async (req: Request, res: Response) => {
    const student = await Student.findOne({ userId: req.user!.id, isDeleted: false })
      .populate('userId', 'firstName lastName email phone')
      .populate('programId', 'code name')
      .populate('departmentId', 'code name')
      .populate('yearLevelId', 'name levelNumber')
      .populate('sectionId', 'code name')
      .lean();
    if (!student) throw ApiError.notFound('Student profile not found');
    return sendSuccess(res, student);
  })
);

router.post(
  '/students',
  requirePermission(PERMISSIONS.STUDENTS_CREATE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const {
      email,
      password,
      firstName,
      lastName,
      studentNumber,
      programId,
      departmentId,
      yearLevelId,
      sectionId,
      guardianName,
      guardianEmail,
      guardianPhone,
    } = req.body;

    const passwordHash = await bcrypt.hash(password || env.seedDefaultPassword, 10);
    const user = await User.create({
      email: String(email).toLowerCase(),
      passwordHash,
      firstName,
      lastName,
      role: ROLES.STUDENT,
      institutionId,
    });

    const qrCodeToken = `QR-${institutionId.slice(-4)}-${studentNumber}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const student = await Student.create({
      institutionId,
      userId: user._id,
      studentNumber,
      qrCodeToken,
      programId,
      departmentId,
      yearLevelId,
      sectionId,
      guardianName,
      guardianEmail,
      guardianPhone,
    });

    const ay = await AcademicYear.findOne({ institutionId, isCurrent: true });
    const sem = await Semester.findOne({ institutionId, isCurrent: true });
    if (ay && sem) {
      await Enrollment.create({
        institutionId,
        studentId: student._id,
        academicYearId: ay._id,
        semesterId: sem._id,
        programId,
        yearLevelId,
        sectionId,
      });
    }

    return sendSuccess(res, student, 'Student created', 201);
  })
);

// TEACHERS
router.get(
  '/teachers',
  requirePermission(PERMISSIONS.TEACHERS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const items = await Teacher.find({ institutionId, isDeleted: false })
      .populate('userId', 'firstName lastName email status phone')
      .populate('departmentId', 'code name')
      .sort({ employeeNumber: 1 })
      .lean();
    return sendSuccess(res, items);
  })
);

router.post(
  '/teachers',
  requirePermission(PERMISSIONS.TEACHERS_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const { email, password, firstName, lastName, employeeNumber, departmentId, specialization, employmentType } =
      req.body;
    const passwordHash = await bcrypt.hash(password || env.seedDefaultPassword, 10);
    const user = await User.create({
      email: String(email).toLowerCase(),
      passwordHash,
      firstName,
      lastName,
      role: ROLES.TEACHER,
      institutionId,
    });
    const teacher = await Teacher.create({
      institutionId,
      userId: user._id,
      employeeNumber,
      departmentId,
      specialization,
      employmentType: employmentType || 'FULL_TIME',
    });
    return sendSuccess(res, teacher, 'Teacher created', 201);
  })
);

// ENROLLMENTS & TEACHING ASSIGNMENTS
router.get(
  '/enrollments',
  requirePermission(PERMISSIONS.ACADEMICS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const filter: Record<string, unknown> = { institutionId };
    if (req.user!.role === ROLES.STUDENT) {
      const student = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!student) throw ApiError.notFound('Student profile not found');
      filter.studentId = student._id;
    }
    const items = await SubjectEnrollment.find(filter)
      .populate({ path: 'studentId', populate: { path: 'userId', select: 'firstName lastName' } })
      .populate('subjectId', 'code name units')
      .populate('sectionId', 'code name')
      .lean();
    return sendSuccess(res, items);
  })
);

router.post(
  '/enrollments',
  requirePermission(PERMISSIONS.ENROLLMENTS_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const { studentId, subjectId, sectionId, academicYearId, semesterId } = req.body;
    const student = await Student.findOne({ _id: studentId, institutionId });
    if (!student) throw ApiError.notFound('Student not found');

    let enrollment = await Enrollment.findOne({
      institutionId,
      studentId,
      academicYearId,
      semesterId,
    });
    if (!enrollment) {
      enrollment = await Enrollment.create({
        institutionId,
        studentId,
        academicYearId,
        semesterId,
        programId: student.programId,
        yearLevelId: student.yearLevelId,
        sectionId,
      });
    }

    const subjEnr = await SubjectEnrollment.findOneAndUpdate(
      { institutionId, studentId, subjectId, academicYearId, semesterId },
      { $set: { enrollmentId: enrollment._id, sectionId, status: 'ENROLLED' } },
      { upsert: true, new: true }
    );
    return sendSuccess(res, subjEnr, 'Student enrolled in subject', 201);
  })
);

// SCHEDULES (scoped for Teacher & Student!)
router.get(
  '/schedules',
  requirePermission(PERMISSIONS.SCHEDULES_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const filter: Record<string, unknown> = { institutionId, isActive: true };

    if (req.user!.role === ROLES.TEACHER) {
      const teacher = await Teacher.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!teacher) throw ApiError.notFound('Teacher profile not found');
      filter.teacherId = teacher._id;
    } else if (req.user!.role === ROLES.STUDENT) {
      const student = await Student.findOne({ userId: req.user!.id, institutionId }).lean();
      if (!student) throw ApiError.notFound('Student profile not found');
      const enrolled = await SubjectEnrollment.find({ studentId: student._id, status: 'ENROLLED' }).lean();
      filter.sectionId = student.sectionId;
      filter.subjectId = { $in: enrolled.map((e) => e.subjectId) };
    } else {
      if (req.query.sectionId) filter.sectionId = req.query.sectionId;
      if (req.query.teacherId) filter.teacherId = req.query.teacherId;
    }

    const items = await ClassSchedule.find(filter)
      .populate('subjectId', 'code name units')
      .populate('sectionId', 'code name')
      .populate('roomId', 'code name building')
      .populate({ path: 'teacherId', populate: { path: 'userId', select: 'firstName lastName' } })
      .sort({ dayOfWeek: 1, startTime: 1 })
      .lean();

    return sendSuccess(res, items);
  })
);

router.post(
  '/schedules',
  requirePermission(PERMISSIONS.SCHEDULES_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const schedule = await ClassSchedule.create({ ...req.body, institutionId });
    await TeachingAssignment.findOneAndUpdate(
      {
        institutionId,
        teacherId: req.body.teacherId,
        subjectId: req.body.subjectId,
        sectionId: req.body.sectionId,
        academicYearId: req.body.academicYearId,
        semesterId: req.body.semesterId,
      },
      { $set: { isActive: true } },
      { upsert: true }
    );
    return sendSuccess(res, schedule, 'Class schedule created', 201);
  })
);

export default router;
