import mongoose, { Schema, Document } from 'mongoose';

export type ExcuseStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface IExcuseSlip extends Document {
  institutionId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  subjectId: mongoose.Types.ObjectId;
  attendanceSessionId?: mongoose.Types.ObjectId | null;
  attendanceRecordId?: mongoose.Types.ObjectId | null;
  date: string;
  reason: string;
  description: string;
  documentPath?: string;
  documentOriginalName?: string;
  documentMimeType?: string;
  status: ExcuseStatus;
  reviewedBy?: mongoose.Types.ObjectId | null;
  reviewedAt?: Date | null;
  reviewRemarks?: string;
}

const excuseSlipSchema = new Schema<IExcuseSlip>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    attendanceSessionId: { type: Schema.Types.ObjectId, ref: 'AttendanceSession', default: null },
    attendanceRecordId: { type: Schema.Types.ObjectId, ref: 'AttendanceRecord', default: null },
    date: { type: String, required: true },
    reason: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    documentPath: { type: String },
    documentOriginalName: { type: String },
    documentMimeType: { type: String },
    status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], default: 'PENDING' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewRemarks: { type: String },
  },
  { timestamps: true }
);

excuseSlipSchema.index({ institutionId: 1, studentId: 1, date: -1 });
excuseSlipSchema.index({ institutionId: 1, status: 1 });

export const ExcuseSlip = mongoose.model<IExcuseSlip>('ExcuseSlip', excuseSlipSchema);

export interface IExcuseSlipReview extends Document {
  institutionId: mongoose.Types.ObjectId;
  excuseSlipId: mongoose.Types.ObjectId;
  reviewerId: mongoose.Types.ObjectId;
  previousStatus: ExcuseStatus;
  newStatus: ExcuseStatus;
  remarks?: string;
  reviewedAt: Date;
}

const excuseSlipReviewSchema = new Schema<IExcuseSlipReview>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    excuseSlipId: { type: Schema.Types.ObjectId, ref: 'ExcuseSlip', required: true },
    reviewerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    previousStatus: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], required: true },
    newStatus: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED'], required: true },
    remarks: { type: String },
    reviewedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const ExcuseSlipReview = mongoose.model<IExcuseSlipReview>('ExcuseSlipReview', excuseSlipReviewSchema);
