import mongoose, { Schema, Document } from 'mongoose';

export interface IAwardType extends Document {
  institutionId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  description?: string;
  period: 'MONTHLY' | 'SEMESTER' | 'ACADEMIC_YEAR';
  minAttendanceRate: number;
  allowLate: boolean;
  allowExcused: boolean;
  isActive: boolean;
}

const awardTypeSchema = new Schema<IAwardType>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String },
    period: { type: String, enum: ['MONTHLY', 'SEMESTER', 'ACADEMIC_YEAR'], required: true },
    minAttendanceRate: { type: Number, default: 100 },
    allowLate: { type: Boolean, default: false },
    allowExcused: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

awardTypeSchema.index({ institutionId: 1, code: 1 }, { unique: true });

export const AwardType = mongoose.model<IAwardType>('AwardType', awardTypeSchema);

export interface IStudentAward extends Document {
  institutionId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  awardTypeId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  semesterId?: mongoose.Types.ObjectId | null;
  periodKey: string; // e.g., "2026-11" or "SEM-1-2026"
  attendanceRate: number;
  issuedBy: mongoose.Types.ObjectId;
  issuedAt: Date;
}

const studentAwardSchema = new Schema<IStudentAward>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    awardTypeId: { type: Schema.Types.ObjectId, ref: 'AwardType', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', default: null },
    periodKey: { type: String, required: true },
    attendanceRate: { type: Number, required: true },
    issuedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    issuedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Prevent duplicate award issuance for same student, awardType, and periodKey
studentAwardSchema.index({ institutionId: 1, studentId: 1, awardTypeId: 1, periodKey: 1 }, { unique: true });

export const StudentAward = mongoose.model<IStudentAward>('StudentAward', studentAwardSchema);
