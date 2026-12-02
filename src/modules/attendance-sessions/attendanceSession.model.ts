import mongoose, { Schema, Document } from 'mongoose';

export interface IAttendanceSettings extends Document {
  institutionId: mongoose.Types.ObjectId;
  gracePeriodMinutes: number;
  lateThresholdMinutes: number;
  absenceCutoffMinutes: number;
  allowTimeOut: boolean;
  minMinutesBeforeTimeOut: number;
  allowTeacherSessionCreation: boolean;
  allowTeacherExcuseReview: boolean;
  excusedCountsAsPresentForAwards: boolean;
  lateCountsAgainstPerfectAttendance: boolean;
  autoMarkAbsentEnabled: boolean;
}

const attendanceSettingsSchema = new Schema<IAttendanceSettings>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, unique: true },
    gracePeriodMinutes: { type: Number, default: 10, min: 0, max: 60 },
    lateThresholdMinutes: { type: Number, default: 15, min: 1, max: 120 },
    absenceCutoffMinutes: { type: Number, default: 45, min: 5, max: 240 },
    allowTimeOut: { type: Boolean, default: true },
    minMinutesBeforeTimeOut: { type: Number, default: 10, min: 0, max: 120 },
    allowTeacherSessionCreation: { type: Boolean, default: true },
    allowTeacherExcuseReview: { type: Boolean, default: true },
    excusedCountsAsPresentForAwards: { type: Boolean, default: false },
    lateCountsAgainstPerfectAttendance: { type: Boolean, default: true },
    autoMarkAbsentEnabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const AttendanceSettings = mongoose.model<IAttendanceSettings>(
  'AttendanceSettings',
  attendanceSettingsSchema
);

export interface IAttendanceSession extends Document {
  institutionId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  semesterId: mongoose.Types.ObjectId;
  subjectId: mongoose.Types.ObjectId;
  sectionId: mongoose.Types.ObjectId;
  teacherId: mongoose.Types.ObjectId;
  classScheduleId?: mongoose.Types.ObjectId | null;
  roomId?: mongoose.Types.ObjectId | null;
  date: string; // YYYY-MM-DD
  startTime: Date;
  endTime: Date;
  timeInOpensAt: Date;
  lateAfter: Date;
  absenceCutoffAt: Date;
  status: 'SCHEDULED' | 'OPEN' | 'CLOSED' | 'CANCELLED';
  absenceProcessed: boolean;
  createdBy: mongoose.Types.ObjectId;
}

const attendanceSessionSchema = new Schema<IAttendanceSession>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'Teacher', required: true },
    classScheduleId: { type: Schema.Types.ObjectId, ref: 'ClassSchedule', default: null },
    roomId: { type: Schema.Types.ObjectId, ref: 'Room', default: null },
    date: { type: String, required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    timeInOpensAt: { type: Date, required: true },
    lateAfter: { type: Date, required: true },
    absenceCutoffAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['SCHEDULED', 'OPEN', 'CLOSED', 'CANCELLED'],
      default: 'OPEN',
    },
    absenceProcessed: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

attendanceSessionSchema.index({ institutionId: 1, date: 1, status: 1 });
attendanceSessionSchema.index({ institutionId: 1, subjectId: 1, sectionId: 1, date: 1 });
attendanceSessionSchema.index({ institutionId: 1, teacherId: 1, date: 1 });

export const AttendanceSession = mongoose.model<IAttendanceSession>(
  'AttendanceSession',
  attendanceSessionSchema
);
