import { Router, Request, Response } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { enforceInstitutionScope, requirePermission } from '../../middleware/rbac.middleware.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { Department } from '../departments/department.model.js';
import { Program } from '../programs/program.model.js';
import { YearLevel, Section } from '../sections/section.model.js';
import { Subject } from '../subjects/subject.model.js';
import { AcademicYear, Semester, Room } from './academicTerm.model.js';
import { AttendanceSettings } from '../attendance-sessions/attendanceSession.model.js';
import { Student } from '../students/student.model.js';
import { Teacher } from '../teachers/teacher.model.js';
import { ApiError } from '../../utils/apiError.js';
import { recordAuditLog } from '../audit-logs/auditLog.service.js';

const router = Router();
router.use(authenticate, enforceInstitutionScope);

function requireInstId(req: Request): string {
  const instId = req.scopedInstitutionId;
  if (!instId) throw ApiError.badRequest('institutionId is required');
  return instId;
}

// School Admin Dashboard Overview
router.get(
  '/overview',
  requirePermission(PERMISSIONS.ACADEMICS_VIEW),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = requireInstId(req);
    const [
      totalStudents,
      totalTeachers,
      totalDepartments,
      totalPrograms,
      totalSections,
      activeSubjects,
      currentAcademicYear,
      currentSemester,
      studentsByProgram,
      studentsByDepartment,
    ] = await Promise.all([
      Student.countDocuments({ institutionId, isDeleted: false }),
      Teacher.countDocuments({ institutionId, isDeleted: false }),
      Department.countDocuments({ institutionId, isDeleted: false }),
      Program.countDocuments({ institutionId, isDeleted: false }),
      Section.countDocuments({ institutionId, isDeleted: false }),
      Subject.countDocuments({ institutionId, isDeleted: false, isActive: true }),
      AcademicYear.findOne({ institutionId, isCurrent: true }).lean(),
      Semester.findOne({ institutionId, isCurrent: true }).lean(),
      Student.aggregate([
        { $match: { institutionId: new (await import('mongoose')).default.Types.ObjectId(institutionId), isDeleted: false } },
        { $group: { _id: '$programId', count: { $sum: 1 } } },
        { $lookup: { from: 'programs', localField: '_id', foreignField: '_id', as: 'program' } },
        { $unwind: '$program' },
        { $project: { name: '$program.code', fullName: '$program.name', count: 1 } },
      ]),
      Student.aggregate([
        { $match: { institutionId: new (await import('mongoose')).default.Types.ObjectId(institutionId), isDeleted: false } },
        { $group: { _id: '$departmentId', count: { $sum: 1 } } },
        { $lookup: { from: 'departments', localField: '_id', foreignField: '_id', as: 'department' } },
        { $unwind: '$department' },
        { $project: { name: '$department.code', fullName: '$department.name', count: 1 } },
      ]),
    ]);

    return sendSuccess(res, {
      totalStudents,
      totalTeachers,
      totalDepartments,
      totalPrograms,
      totalSections,
      activeSubjects,
      currentAcademicYear,
      currentSemester,
      studentsByProgram,
      studentsByDepartment,
    });
  })
);

// Departments
router.get('/departments', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await Department.find({ institutionId, isDeleted: false }).sort({ code: 1 }).lean();
  return sendSuccess(res, items);
}));

router.post('/departments', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Department.create({ ...req.body, institutionId });
  await recordAuditLog({ userId: req.user!.id, role: req.user!.role, institutionId, action: 'CREATE_DEPARTMENT', module: 'ACADEMICS', resourceId: String(item._id), req });
  return sendSuccess(res, item, 'Department created', 201);
}));

router.patch('/departments/:id', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Department.findOneAndUpdate({ _id: req.params.id, institutionId }, { $set: req.body }, { new: true });
  if (!item) throw ApiError.notFound('Department not found');
  return sendSuccess(res, item, 'Department updated');
}));

router.delete('/departments/:id', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Department.findOneAndUpdate({ _id: req.params.id, institutionId }, { $set: { isDeleted: true } }, { new: true });
  if (!item) throw ApiError.notFound('Department not found');
  return sendSuccess(res, null, 'Department deleted');
}));

// Programs
router.get('/programs', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await Program.find({ institutionId, isDeleted: false }).populate('departmentId', 'code name').sort({ code: 1 }).lean();
  return sendSuccess(res, items);
}));

router.post('/programs', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Program.create({ ...req.body, institutionId });
  return sendSuccess(res, item, 'Program created', 201);
}));

router.patch('/programs/:id', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Program.findOneAndUpdate({ _id: req.params.id, institutionId }, { $set: req.body }, { new: true });
  if (!item) throw ApiError.notFound('Program not found');
  return sendSuccess(res, item, 'Program updated');
}));

router.delete('/programs/:id', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Program.findOneAndUpdate({ _id: req.params.id, institutionId }, { $set: { isDeleted: true } }, { new: true });
  if (!item) throw ApiError.notFound('Program not found');
  return sendSuccess(res, null, 'Program deleted');
}));

// Year Levels
router.get('/year-levels', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await YearLevel.find({ institutionId }).sort({ levelNumber: 1 }).lean();
  return sendSuccess(res, items);
}));

router.post('/year-levels', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await YearLevel.create({ ...req.body, institutionId });
  return sendSuccess(res, item, 'Year level created', 201);
}));

// Sections
router.get('/sections', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await Section.find({ institutionId, isDeleted: false })
    .populate('programId', 'code name')
    .populate('yearLevelId', 'name levelNumber')
    .sort({ code: 1 })
    .lean();
  return sendSuccess(res, items);
}));

router.post('/sections', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Section.create({ ...req.body, institutionId });
  return sendSuccess(res, item, 'Section created', 201);
}));

router.patch('/sections/:id', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Section.findOneAndUpdate({ _id: req.params.id, institutionId }, { $set: req.body }, { new: true });
  if (!item) throw ApiError.notFound('Section not found');
  return sendSuccess(res, item, 'Section updated');
}));

// Subjects
router.get('/subjects', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await Subject.find({ institutionId, isDeleted: false })
    .populate('departmentId', 'code name')
    .populate('programId', 'code name')
    .sort({ code: 1 })
    .lean();
  return sendSuccess(res, items);
}));

router.post('/subjects', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Subject.create({ ...req.body, institutionId });
  return sendSuccess(res, item, 'Subject created', 201);
}));

router.patch('/subjects/:id', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Subject.findOneAndUpdate({ _id: req.params.id, institutionId }, { $set: req.body }, { new: true });
  if (!item) throw ApiError.notFound('Subject not found');
  return sendSuccess(res, item, 'Subject updated');
}));

// Rooms
router.get('/rooms', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await Room.find({ institutionId }).sort({ code: 1 }).lean();
  return sendSuccess(res, items);
}));

router.post('/rooms', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const item = await Room.create({ ...req.body, institutionId });
  return sendSuccess(res, item, 'Room created', 201);
}));

// Academic Years & Semesters
router.get('/academic-years', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await AcademicYear.find({ institutionId }).sort({ startDate: -1 }).lean();
  return sendSuccess(res, items);
}));

router.post('/academic-years', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  if (req.body.isCurrent) {
    await AcademicYear.updateMany({ institutionId }, { $set: { isCurrent: false } });
  }
  const item = await AcademicYear.create({ ...req.body, institutionId });
  return sendSuccess(res, item, 'Academic year created', 201);
}));

router.get('/semesters', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const items = await Semester.find({ institutionId }).populate('academicYearId', 'name').sort({ startDate: -1 }).lean();
  return sendSuccess(res, items);
}));

router.post('/semesters', requirePermission(PERMISSIONS.ACADEMICS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  if (req.body.isCurrent) {
    await Semester.updateMany({ institutionId }, { $set: { isCurrent: false } });
  }
  const item = await Semester.create({ ...req.body, institutionId });
  return sendSuccess(res, item, 'Semester created', 201);
}));

// Attendance Settings
router.get('/attendance-settings', requirePermission(PERMISSIONS.ACADEMICS_VIEW), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  let settings = await AttendanceSettings.findOne({ institutionId });
  if (!settings) {
    settings = await AttendanceSettings.create({ institutionId });
  }
  return sendSuccess(res, settings);
}));

router.patch('/attendance-settings', requirePermission(PERMISSIONS.SETTINGS_MANAGE), asyncHandler(async (req, res) => {
  const institutionId = requireInstId(req);
  const prev = await AttendanceSettings.findOne({ institutionId }).lean();
  const updated = await AttendanceSettings.findOneAndUpdate(
    { institutionId },
    { $set: req.body },
    { upsert: true, new: true }
  );
  await recordAuditLog({
    userId: req.user!.id,
    userEmail: req.user!.email,
    role: req.user!.role,
    institutionId,
    action: 'UPDATE_ATTENDANCE_SETTINGS',
    module: 'SETTINGS',
    resourceId: String(updated._id),
    previousValues: prev as unknown as Record<string, unknown>,
    newValues: req.body,
    req,
  });
  return sendSuccess(res, updated, 'Attendance settings updated');
}));

export default router;
