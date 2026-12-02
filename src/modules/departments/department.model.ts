import mongoose, { Schema, Document } from 'mongoose';

export interface IDepartment extends Document {
  institutionId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  description?: string;
  headName?: string;
  isActive: boolean;
  isDeleted: boolean;
}

const departmentSchema = new Schema<IDepartment>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String },
    headName: { type: String },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

departmentSchema.index({ institutionId: 1, code: 1 }, { unique: true });

export const Department = mongoose.model<IDepartment>('Department', departmentSchema);
