import mongoose, { Schema, Document } from 'mongoose';

export interface IProgram extends Document {
  institutionId: mongoose.Types.ObjectId;
  departmentId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  description?: string;
  durationYears: number;
  isActive: boolean;
  isDeleted: boolean;
}

const programSchema = new Schema<IProgram>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String },
    durationYears: { type: Number, default: 4 },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

programSchema.index({ institutionId: 1, code: 1 }, { unique: true });

export const Program = mongoose.model<IProgram>('Program', programSchema);
