import mongoose, { Schema, Document } from 'mongoose';

export interface ISubject extends Document {
  institutionId: mongoose.Types.ObjectId;
  departmentId: mongoose.Types.ObjectId;
  programId?: mongoose.Types.ObjectId;
  code: string;
  name: string;
  description?: string;
  units: number;
  lectureHours: number;
  labHours: number;
  isActive: boolean;
  isDeleted: boolean;
}

const subjectSchema = new Schema<ISubject>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    programId: { type: Schema.Types.ObjectId, ref: 'Program' },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String },
    units: { type: Number, default: 3 },
    lectureHours: { type: Number, default: 3 },
    labHours: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

subjectSchema.index({ institutionId: 1, code: 1 }, { unique: true });

export const Subject = mongoose.model<ISubject>('Subject', subjectSchema);
