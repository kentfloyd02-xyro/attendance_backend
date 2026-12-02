import mongoose, { Schema, Document } from 'mongoose';

export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
export type AttendanceMethod = 'QR_SCAN' | 'RFID_SCAN' | 'MANUAL' | 'SYSTEM_AUTO';

export interface IAttendanceRecord extends Document {
  institutionId: mongoose.Types.ObjectId;
  attendanceSessionId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  subjectId: mongoose.Types.ObjectId;
  sectionId: mongoose.Types.ObjectId;
  teacherId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  semesterId: mongoose.Types.ObjectId;
  date: string; // YYYY-MM-DD
  timeIn?: Date | null;
  timeOut?: Date | null;
  status: AttendanceStatus;
  effectiveStatus?: AttendanceStatus;
  excuseSlipId?: mongoose.Types.ObjectId | null;
  method: AttendanceMethod;
  remarks?: string;
  recordedBy?: mongoose.Types.ObjectId | null;
}

const attendanceRecordSchema = new Schema<IAttendanceRecord>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    attendanceSessionId: { type: Schema.Types.ObjectId, ref: 'AttendanceSession', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'Teacher', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    date: { type: String, required: true },
    timeIn: { type: Date, default: null },
    timeOut: { type: Date, default: null },
    status: {
      type: String,
      enum: ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'],
      required: true,
    },
    effectiveStatus: {
      type: String,
      enum: ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'],
    },
    excuseSlipId: { type: Schema.Types.ObjectId, ref: 'ExcuseSlip', default: null },
    method: {
      type: String,
      enum: ['QR_SCAN', 'RFID_SCAN', 'MANUAL', 'SYSTEM_AUTO'],
      required: true,
    },
    remarks: { type: String },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

// Prevent duplicate attendance records for the same student and session
attendanceRecordSchema.index({ attendanceSessionId: 1, studentId: 1 }, { unique: true });
attendanceRecordSchema.index({ institutionId: 1, studentId: 1, date: -1 });
attendanceRecordSchema.index({ institutionId: 1, date: 1, status: 1 });
attendanceRecordSchema.index({ institutionId: 1, subjectId: 1, sectionId: 1, date: 1 });

export const AttendanceRecord = mongoose.model<IAttendanceRecord>(
  'AttendanceRecord',
  attendanceRecordSchema
);

export interface IAttendanceEvent extends Document {
  institutionId: mongoose.Types.ObjectId;
  attendanceSessionId: mongoose.Types.ObjectId;
  attendanceRecordId?: mongoose.Types.ObjectId | null;
  studentId?: mongoose.Types.ObjectId | null;
  eventType: 'TIME_IN' | 'TIME_OUT' | 'AUTO_ABSENT' | 'MANUAL_UPDATE' | 'SCAN_REJECTED';
  method: AttendanceMethod;
  resultStatus: string;
  message?: string;
  deviceId?: mongoose.Types.ObjectId | null;
  actorUserId?: mongoose.Types.ObjectId | null;
  occurredAt: Date;
}

const attendanceEventSchema = new Schema<IAttendanceEvent>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    attendanceSessionId: { type: Schema.Types.ObjectId, ref: 'AttendanceSession', required: true },
    attendanceRecordId: { type: Schema.Types.ObjectId, ref: 'AttendanceRecord', default: null },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', default: null },
    eventType: {
      type: String,
      enum: ['TIME_IN', 'TIME_OUT', 'AUTO_ABSENT', 'MANUAL_UPDATE', 'SCAN_REJECTED'],
      required: true,
    },
    method: {
      type: String,
      enum: ['QR_SCAN', 'RFID_SCAN', 'MANUAL', 'SYSTEM_AUTO'],
      required: true,
    },
    resultStatus: { type: String, required: true },
    message: { type: String },
    deviceId: { type: Schema.Types.ObjectId, ref: 'AttendanceDevice', default: null },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    occurredAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

attendanceEventSchema.index({ institutionId: 1, occurredAt: -1 });

export const AttendanceEvent = mongoose.model<IAttendanceEvent>('AttendanceEvent', attendanceEventSchema);

export interface IAttendanceCorrection extends Document {
  institutionId: mongoose.Types.ObjectId;
  attendanceRecordId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  attendanceSessionId: mongoose.Types.ObjectId;
  previousStatus: AttendanceStatus;
  newStatus: AttendanceStatus;
  previousTimeIn?: Date | null;
  newTimeIn?: Date | null;
  previousTimeOut?: Date | null;
  newTimeOut?: Date | null;
  reason: string;
  correctedBy: mongoose.Types.ObjectId;
  correctedAt: Date;
}

const attendanceCorrectionSchema = new Schema<IAttendanceCorrection>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    attendanceRecordId: { type: Schema.Types.ObjectId, ref: 'AttendanceRecord', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    attendanceSessionId: { type: Schema.Types.ObjectId, ref: 'AttendanceSession', required: true },
    previousStatus: { type: String, enum: ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'], required: true },
    newStatus: { type: String, enum: ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'], required: true },
    previousTimeIn: { type: Date, default: null },
    newTimeIn: { type: Date, default: null },
    previousTimeOut: { type: Date, default: null },
    newTimeOut: { type: Date, default: null },
    reason: { type: String, required: true, trim: true },
    correctedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    correctedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

attendanceCorrectionSchema.index({ attendanceRecordId: 1, correctedAt: -1 });

export const AttendanceCorrection = mongoose.model<IAttendanceCorrection>(
  'AttendanceCorrection',
  attendanceCorrectionSchema
);

export interface IAttendanceDailySummary extends Document {
  institutionId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  date: string; // YYYY-MM-DD
  totalSessions: number;
  completedSessions: number;
  upcomingSessions: number;
  pendingSessions: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  attendanceRate: number;
}

const attendanceDailySummarySchema = new Schema<IAttendanceDailySummary>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    date: { type: String, required: true },
    totalSessions: { type: Number, default: 0 },
    completedSessions: { type: Number, default: 0 },
    upcomingSessions: { type: Number, default: 0 },
    pendingSessions: { type: Number, default: 0 },
    presentCount: { type: Number, default: 0 },
    lateCount: { type: Number, default: 0 },
    absentCount: { type: Number, default: 0 },
    excusedCount: { type: Number, default: 0 },
    attendanceRate: { type: Number, default: 100 },
  },
  { timestamps: true }
);

attendanceDailySummarySchema.index({ institutionId: 1, studentId: 1, date: 1 }, { unique: true });

export const AttendanceDailySummary = mongoose.model<IAttendanceDailySummary>(
  'AttendanceDailySummary',
  attendanceDailySummarySchema
);

export interface ITeacherAttendanceRecord extends Document {
  institutionId: mongoose.Types.ObjectId;
  teacherId: mongoose.Types.ObjectId;
  attendanceSessionId?: mongoose.Types.ObjectId | null;
  date: string;
  timeIn?: Date | null;
  timeOut?: Date | null;
  status: 'PRESENT' | 'LATE' | 'ABSENT' | 'ON_LEAVE';
  remarks?: string;
  recordedBy: mongoose.Types.ObjectId;
}

const teacherAttendanceRecordSchema = new Schema<ITeacherAttendanceRecord>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'Teacher', required: true },
    attendanceSessionId: { type: Schema.Types.ObjectId, ref: 'AttendanceSession', default: null },
    date: { type: String, required: true },
    timeIn: { type: Date, default: null },
    timeOut: { type: Date, default: null },
    status: { type: String, enum: ['PRESENT', 'LATE', 'ABSENT', 'ON_LEAVE'], required: true },
    remarks: { type: String },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

teacherAttendanceRecordSchema.index({ institutionId: 1, teacherId: 1, date: 1 });

export const TeacherAttendanceRecord = mongoose.model<ITeacherAttendanceRecord>(
  'TeacherAttendanceRecord',
  teacherAttendanceRecordSchema
);

export interface IAttendanceDevice extends Document {
  institutionId: mongoose.Types.ObjectId;
  name: string;
  deviceCode: string;
  type: 'QR_BROWSER' | 'RFID_USB' | 'RFID_NETWORK';
  location?: string;
  status: 'CONNECTED' | 'DISCONNECTED' | 'MAINTENANCE';
  lastHeartbeatAt?: Date | null;
}

const attendanceDeviceSchema = new Schema<IAttendanceDevice>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    name: { type: String, required: true },
    deviceCode: { type: String, required: true },
    type: { type: String, enum: ['QR_BROWSER', 'RFID_USB', 'RFID_NETWORK'], required: true },
    location: { type: String },
    status: { type: String, enum: ['CONNECTED', 'DISCONNECTED', 'MAINTENANCE'], default: 'DISCONNECTED' },
    lastHeartbeatAt: { type: Date, default: null },
  },
  { timestamps: true }
);

attendanceDeviceSchema.index({ institutionId: 1, deviceCode: 1 }, { unique: true });

export const AttendanceDevice = mongoose.model<IAttendanceDevice>('AttendanceDevice', attendanceDeviceSchema);

export interface IDeviceLog extends Document {
  institutionId: mongoose.Types.ObjectId;
  deviceId: mongoose.Types.ObjectId;
  event: string;
  details?: string;
  occurredAt: Date;
}

const deviceLogSchema = new Schema<IDeviceLog>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    deviceId: { type: Schema.Types.ObjectId, ref: 'AttendanceDevice', required: true },
    event: { type: String, required: true },
    details: { type: String },
    occurredAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const DeviceLog = mongoose.model<IDeviceLog>('DeviceLog', deviceLogSchema);
