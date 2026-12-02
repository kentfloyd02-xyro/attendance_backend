import mongoose from 'mongoose';
import {
  AttendanceSettings,
  AttendanceSession,
  IAttendanceSession,
} from '../attendance-sessions/attendanceSession.model.js';
import {
  AttendanceRecord,
  AttendanceEvent,
  AttendanceCorrection,
  AttendanceDailySummary,
  AttendanceStatus,
  AttendanceMethod,
} from './attendance.model.js';
import { Student } from '../students/student.model.js';
import { SubjectEnrollment, Enrollment } from '../enrollments/enrollment.model.js';
import { ApiError } from '../../utils/apiError.js';
import { recordAuditLog } from '../audit-logs/auditLog.service.js';

let socketEmitter: ((institutionId: string, event: string, payload: unknown) => void) | null = null;

export function registerAttendanceSocketEmitter(
  emitter: (institutionId: string, event: string, payload: unknown) => void
) {
  socketEmitter = emitter;
}

export async function getOrCreateAttendanceSettings(institutionId: string) {
  let settings = await AttendanceSettings.findOne({ institutionId });
  if (!settings) {
    settings = await AttendanceSettings.create({ institutionId });
  }
  return settings;
}

export async function createAttendanceSession(input: {
  institutionId: string;
  academicYearId: string;
  semesterId: string;
  subjectId: string;
  sectionId: string;
  teacherId: string;
  classScheduleId?: string | null;
  roomId?: string | null;
  date: string;
  startTime: Date;
  endTime: Date;
  createdBy: string;
  status?: 'SCHEDULED' | 'OPEN';
}): Promise<IAttendanceSession> {
  const settings = await getOrCreateAttendanceSettings(input.institutionId);

  const timeInOpensAt = new Date(input.startTime.getTime() - settings.gracePeriodMinutes * 60000);
  const lateAfter = new Date(input.startTime.getTime() + settings.lateThresholdMinutes * 60000);
  const absenceCutoffAt = new Date(input.startTime.getTime() + settings.absenceCutoffMinutes * 60000);

  return AttendanceSession.create({
    institutionId: input.institutionId,
    academicYearId: input.academicYearId,
    semesterId: input.semesterId,
    subjectId: input.subjectId,
    sectionId: input.sectionId,
    teacherId: input.teacherId,
    classScheduleId: input.classScheduleId || null,
    roomId: input.roomId || null,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    timeInOpensAt,
    lateAfter,
    absenceCutoffAt,
    status: input.status || 'OPEN',
    createdBy: input.createdBy,
  });
}

export async function recalculateDailySummary(
  institutionId: string,
  studentId: string,
  date: string
) {
  const student = await Student.findById(studentId).lean();
  if (!student) return null;

  const enrolledSubjects = await SubjectEnrollment.find({
    institutionId,
    studentId,
    status: 'ENROLLED',
  }).lean();

  const subjectIds = enrolledSubjects.map((e) => e.subjectId);
  const sessions = await AttendanceSession.find({
    institutionId,
    date,
    sectionId: student.sectionId,
    subjectId: { $in: subjectIds },
    status: { $ne: 'CANCELLED' },
  }).lean();

  const records = await AttendanceRecord.find({
    institutionId,
    studentId,
    date,
  }).lean();

  const recordBySession = new Map(records.map((r) => [String(r.attendanceSessionId), r]));
  const now = new Date();

  let completedSessions = 0;
  let upcomingSessions = 0;
  let pendingSessions = 0;
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let excusedCount = 0;

  for (const session of sessions) {
    const rec = recordBySession.get(String(session._id));
    if (rec) {
      completedSessions++;
      const status = rec.effectiveStatus || rec.status;
      if (status === 'PRESENT') presentCount++;
      else if (status === 'LATE') lateCount++;
      else if (status === 'ABSENT') absentCount++;
      else if (status === 'EXCUSED') excusedCount++;
    } else if (new Date(session.startTime) > now && session.status === 'SCHEDULED') {
      // Upcoming classes must NOT be counted as absences
      upcomingSessions++;
    } else if (session.status === 'OPEN' && now <= new Date(session.absenceCutoffAt)) {
      pendingSessions++;
    } else {
      completedSessions++;
      absentCount++;
    }
  }

  const denominator = presentCount + lateCount + absentCount + excusedCount;
  const attendanceRate =
    denominator > 0 ? Math.round(((presentCount + lateCount + excusedCount) / denominator) * 100) : 100;

  return AttendanceDailySummary.findOneAndUpdate(
    { institutionId, studentId, date },
    {
      $set: {
        totalSessions: sessions.length,
        completedSessions,
        upcomingSessions,
        pendingSessions,
        presentCount,
        lateCount,
        absentCount,
        excusedCount,
        attendanceRate,
      },
    },
    { upsert: true, new: true }
  );
}

export interface ScanInput {
  institutionId: string;
  sessionId: string;
  identifier: string; // qrCodeToken or rfidTag
  identifierType: 'QR' | 'RFID';
  direction: 'TIME_IN' | 'TIME_OUT';
  actorUserId: string;
  scanTime?: Date;
}

export async function processScan(input: ScanInput) {
  const now = input.scanTime || new Date();
  const method: AttendanceMethod = input.identifierType === 'QR' ? 'QR_SCAN' : 'RFID_SCAN';

  const session = await AttendanceSession.findOne({
    _id: input.sessionId,
    institutionId: input.institutionId,
  });

  if (!session) {
    throw ApiError.notFound('Attendance session not found');
  }
  if (session.status === 'CLOSED' || session.status === 'CANCELLED') {
    throw ApiError.badRequest(`Attendance session is ${session.status.toLowerCase()}`);
  }
  if (session.status !== 'OPEN') {
    throw ApiError.badRequest('Attendance session is not open for scanning');
  }

  const studentQuery =
    input.identifierType === 'QR'
      ? { institutionId: input.institutionId, qrCodeToken: input.identifier, isDeleted: false }
      : { institutionId: input.institutionId, rfidTag: input.identifier, isDeleted: false };

  const student = await Student.findOne(studentQuery).populate('userId', 'firstName lastName email status');
  if (!student) {
    await AttendanceEvent.create({
      institutionId: input.institutionId,
      attendanceSessionId: session._id,
      eventType: 'SCAN_REJECTED',
      method,
      resultStatus: 'UNKNOWN_STUDENT',
      message: `Unrecognized ${input.identifierType} identifier`,
      actorUserId: input.actorUserId,
    });
    throw ApiError.notFound('Unknown student identifier');
  }

  if (student.status !== 'ENROLLED') {
    throw ApiError.badRequest(`Student status is ${student.status}, cannot record attendance`);
  }

  // Validate enrollment in subject & section
  const subjectEnrolled = await SubjectEnrollment.findOne({
    institutionId: input.institutionId,
    studentId: student._id,
    subjectId: session.subjectId,
    sectionId: session.sectionId,
    status: 'ENROLLED',
  });

  const sectionEnrolled = subjectEnrolled
    ? subjectEnrolled
    : await Enrollment.findOne({
        institutionId: input.institutionId,
        studentId: student._id,
        sectionId: session.sectionId,
        academicYearId: session.academicYearId,
        semesterId: session.semesterId,
        status: 'ACTIVE',
      });

  if (!sectionEnrolled) {
    await AttendanceEvent.create({
      institutionId: input.institutionId,
      attendanceSessionId: session._id,
      studentId: student._id,
      eventType: 'SCAN_REJECTED',
      method,
      resultStatus: 'NOT_ENROLLED',
      message: 'Student is not enrolled in this subject/section',
      actorUserId: input.actorUserId,
    });
    throw ApiError.badRequest('Student is not enrolled in this class section');
  }

  const settings = await getOrCreateAttendanceSettings(input.institutionId);
  const existingRecord = await AttendanceRecord.findOne({
    attendanceSessionId: session._id,
    studentId: student._id,
  });

  if (input.direction === 'TIME_IN') {
    if (existingRecord && existingRecord.timeIn) {
      await AttendanceEvent.create({
        institutionId: input.institutionId,
        attendanceSessionId: session._id,
        attendanceRecordId: existingRecord._id,
        studentId: student._id,
        eventType: 'SCAN_REJECTED',
        method,
        resultStatus: 'DUPLICATE_TIME_IN',
        message: 'Duplicate time-in rejected',
        actorUserId: input.actorUserId,
      });
      throw ApiError.conflict('Duplicate scan: student has already timed in for this session');
    }

    const status: AttendanceStatus = now > session.lateAfter ? 'LATE' : 'PRESENT';

    const record = existingRecord
      ? await AttendanceRecord.findByIdAndUpdate(
          existingRecord._id,
          {
            $set: {
              timeIn: now,
              status,
              effectiveStatus: status,
              method,
              recordedBy: input.actorUserId,
            },
          },
          { new: true }
        )
      : await AttendanceRecord.create({
          institutionId: input.institutionId,
          attendanceSessionId: session._id,
          studentId: student._id,
          subjectId: session.subjectId,
          sectionId: session.sectionId,
          teacherId: session.teacherId,
          academicYearId: session.academicYearId,
          semesterId: session.semesterId,
          date: session.date,
          timeIn: now,
          status,
          effectiveStatus: status,
          method,
          recordedBy: input.actorUserId,
        });

    await AttendanceEvent.create({
      institutionId: input.institutionId,
      attendanceSessionId: session._id,
      attendanceRecordId: record!._id,
      studentId: student._id,
      eventType: 'TIME_IN',
      method,
      resultStatus: status,
      message: `Timed in as ${status}`,
      actorUserId: input.actorUserId,
      occurredAt: now,
    });

    await recalculateDailySummary(input.institutionId, String(student._id), session.date);

    if (socketEmitter) {
      socketEmitter(input.institutionId, 'attendance:scan', {
        sessionId: String(session._id),
        studentId: String(student._id),
        status,
        direction: 'TIME_IN',
        timestamp: now,
      });
    }

    return { record, student, status, direction: 'TIME_IN' };
  }

  // TIME_OUT
  if (!settings.allowTimeOut) {
    throw ApiError.badRequest('Time-out scanning is disabled by institutional settings');
  }
  if (!existingRecord || !existingRecord.timeIn) {
    throw ApiError.badRequest('Cannot record time-out before a valid time-in');
  }
  if (existingRecord.timeOut) {
    throw ApiError.conflict('Duplicate scan: student has already timed out for this session');
  }

  const minutesSinceIn = (now.getTime() - new Date(existingRecord.timeIn).getTime()) / 60000;
  if (minutesSinceIn < settings.minMinutesBeforeTimeOut) {
    throw ApiError.badRequest(
      `Time-out requires at least ${settings.minMinutesBeforeTimeOut} minutes after time-in`
    );
  }

  existingRecord.timeOut = now;
  await existingRecord.save();

  await AttendanceEvent.create({
    institutionId: input.institutionId,
    attendanceSessionId: session._id,
    attendanceRecordId: existingRecord._id,
    studentId: student._id,
    eventType: 'TIME_OUT',
    method,
    resultStatus: 'TIMED_OUT',
    message: 'Student timed out',
    actorUserId: input.actorUserId,
    occurredAt: now,
  });

  if (socketEmitter) {
    socketEmitter(input.institutionId, 'attendance:scan', {
      sessionId: String(session._id),
      studentId: String(student._id),
      status: existingRecord.status,
      direction: 'TIME_OUT',
      timestamp: now,
    });
  }

  return { record: existingRecord, student, status: existingRecord.status, direction: 'TIME_OUT' };
}

export async function markOrCorrectAttendance(input: {
  institutionId: string;
  sessionId: string;
  studentId: string;
  status: AttendanceStatus;
  timeIn?: Date | null;
  timeOut?: Date | null;
  remarks?: string;
  reason?: string;
  actorUserId: string;
  actorRole: string;
}) {
  const session = await AttendanceSession.findOne({
    _id: input.sessionId,
    institutionId: input.institutionId,
  });
  if (!session) throw ApiError.notFound('Attendance session not found');

  const existing = await AttendanceRecord.findOne({
    attendanceSessionId: session._id,
    studentId: input.studentId,
  });

  if (existing) {
    if (!input.reason || input.reason.trim().length < 3) {
      throw ApiError.badRequest('A reason is required when modifying an existing attendance record');
    }

    const previousStatus = existing.status;
    const previousTimeIn = existing.timeIn;
    const previousTimeOut = existing.timeOut;

    await AttendanceCorrection.create({
      institutionId: input.institutionId,
      attendanceRecordId: existing._id,
      studentId: existing.studentId,
      attendanceSessionId: session._id,
      previousStatus,
      newStatus: input.status,
      previousTimeIn,
      newTimeIn: input.timeIn !== undefined ? input.timeIn : existing.timeIn,
      previousTimeOut,
      newTimeOut: input.timeOut !== undefined ? input.timeOut : existing.timeOut,
      reason: input.reason,
      correctedBy: input.actorUserId,
    });

    existing.status = input.status;
    existing.effectiveStatus = input.status;
    if (input.timeIn !== undefined) existing.timeIn = input.timeIn;
    if (input.timeOut !== undefined) existing.timeOut = input.timeOut;
    if (input.remarks !== undefined) existing.remarks = input.remarks;
    existing.method = 'MANUAL';
    existing.recordedBy = new mongoose.Types.ObjectId(input.actorUserId);
    await existing.save();

    await AttendanceEvent.create({
      institutionId: input.institutionId,
      attendanceSessionId: session._id,
      attendanceRecordId: existing._id,
      studentId: existing.studentId,
      eventType: 'MANUAL_UPDATE',
      method: 'MANUAL',
      resultStatus: input.status,
      message: input.reason,
      actorUserId: input.actorUserId,
    });

    await recordAuditLog({
      userId: input.actorUserId,
      role: input.actorRole,
      institutionId: input.institutionId,
      action: 'ATTENDANCE_CORRECTION',
      module: 'ATTENDANCE',
      resourceId: String(existing._id),
      previousValues: { status: previousStatus, timeIn: previousTimeIn, timeOut: previousTimeOut },
      newValues: { status: existing.status, timeIn: existing.timeIn, timeOut: existing.timeOut, reason: input.reason },
    });

    await recalculateDailySummary(input.institutionId, input.studentId, session.date);
    return existing;
  }

  const created = await AttendanceRecord.create({
    institutionId: input.institutionId,
    attendanceSessionId: session._id,
    studentId: input.studentId,
    subjectId: session.subjectId,
    sectionId: session.sectionId,
    teacherId: session.teacherId,
    academicYearId: session.academicYearId,
    semesterId: session.semesterId,
    date: session.date,
    timeIn: input.timeIn ?? (input.status === 'PRESENT' || input.status === 'LATE' ? new Date() : null),
    timeOut: input.timeOut ?? null,
    status: input.status,
    effectiveStatus: input.status,
    method: 'MANUAL',
    remarks: input.remarks,
    recordedBy: input.actorUserId,
  });

  await AttendanceEvent.create({
    institutionId: input.institutionId,
    attendanceSessionId: session._id,
    attendanceRecordId: created._id,
    studentId: created.studentId,
    eventType: 'MANUAL_UPDATE',
    method: 'MANUAL',
    resultStatus: input.status,
    message: input.remarks || 'Manual attendance entry',
    actorUserId: input.actorUserId,
  });

  await recordAuditLog({
    userId: input.actorUserId,
    role: input.actorRole,
    institutionId: input.institutionId,
    action: 'ATTENDANCE_MANUAL_CREATE',
    module: 'ATTENDANCE',
    resourceId: String(created._id),
    newValues: { status: created.status, studentId: input.studentId },
  });

  await recalculateDailySummary(input.institutionId, input.studentId, session.date);
  return created;
}

/**
 * Idempotent automatic absence detection for a session past its absenceCutoffAt.
 */
export async function processAutomaticAbsences(institutionId: string, sessionId: string, actorUserId?: string) {
  const session = await AttendanceSession.findOne({ _id: sessionId, institutionId });
  if (!session) throw ApiError.notFound('Attendance session not found');

  const enrolled = await SubjectEnrollment.find({
    institutionId,
    subjectId: session.subjectId,
    sectionId: session.sectionId,
    status: 'ENROLLED',
  }).lean();

  const existingRecords = await AttendanceRecord.find({
    attendanceSessionId: session._id,
  }).lean();
  const recordedStudentIds = new Set(existingRecords.map((r) => String(r.studentId)));

  const createdAbsences = [];
  for (const enr of enrolled) {
    const sid = String(enr.studentId);
    if (recordedStudentIds.has(sid)) continue;

    try {
      const rec = await AttendanceRecord.create({
        institutionId,
        attendanceSessionId: session._id,
        studentId: enr.studentId,
        subjectId: session.subjectId,
        sectionId: session.sectionId,
        teacherId: session.teacherId,
        academicYearId: session.academicYearId,
        semesterId: session.semesterId,
        date: session.date,
        status: 'ABSENT',
        effectiveStatus: 'ABSENT',
        method: 'SYSTEM_AUTO',
        remarks: 'Automatically marked absent after cutoff',
        recordedBy: actorUserId || null,
      });

      await AttendanceEvent.create({
        institutionId,
        attendanceSessionId: session._id,
        attendanceRecordId: rec._id,
        studentId: enr.studentId,
        eventType: 'AUTO_ABSENT',
        method: 'SYSTEM_AUTO',
        resultStatus: 'ABSENT',
        message: 'Automatic absence detection',
        actorUserId: actorUserId || null,
      });

      await recalculateDailySummary(institutionId, sid, session.date);
      createdAbsences.push(rec);
    } catch (err) {
      // Ignore duplicate key if concurrent run already inserted
      if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: number }).code === 11000) {
        continue;
      }
      throw err;
    }
  }

  session.absenceProcessed = true;
  await session.save();

  return {
    sessionId: String(session._id),
    markedAbsentCount: createdAbsences.length,
    totalEnrolled: enrolled.length,
  };
}
