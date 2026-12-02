import mongoose, { Schema, Document } from 'mongoose';

export interface IStudent extends Document {
  institutionId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  studentNumber: string;
  qrCodeToken: string;
  rfidTag?: string;
  programId: mongoose.Types.ObjectId;
  departmentId: mongoose.Types.ObjectId;
  yearLevelId: mongoose.Types.ObjectId;
  sectionId: mongoose.Types.ObjectId;
  guardianName?: string;
  guardianPhone?: string;
  guardianEmail?: string;
  status: 'ENROLLED' | 'DROPPED' | 'GRADUATED' | 'LOA';
  isDeleted: boolean;
}

const studentSchema = new Schema<IStudent>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    studentNumber: { type: String, required: true, trim: true },
    qrCodeToken: { type: String, required: true, unique: true, trim: true },
    rfidTag: { type: String, trim: true, sparse: true },
    programId: { type: Schema.Types.ObjectId, ref: 'Program', required: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    yearLevelId: { type: Schema.Types.ObjectId, ref: 'YearLevel', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    guardianName: { type: String },
    guardianPhone: { type: String },
    guardianEmail: { type: String },
    status: { type: String, enum: ['ENROLLED', 'DROPPED', 'GRADUATED', 'LOA'], default: 'ENROLLED' },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

studentSchema.index({ institutionId: 1, studentNumber: 1 }, { unique: true });
studentSchema.index({ institutionId: 1, sectionId: 1 });
studentSchema.index({ institutionId: 1, programId: 1, yearLevelId: 1 });

export const Student = mongoose.model<IStudent>('Student', studentSchema);
