import mongoose, { Schema, Document } from 'mongoose';

export interface ITeacher extends Document {
  institutionId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  employeeNumber: string;
  departmentId: mongoose.Types.ObjectId;
  specialization?: string;
  employmentType: 'FULL_TIME' | 'PART_TIME';
  status: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE';
  isDeleted: boolean;
}

const teacherSchema = new Schema<ITeacher>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    employeeNumber: { type: String, required: true, trim: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    specialization: { type: String },
    employmentType: { type: String, enum: ['FULL_TIME', 'PART_TIME'], default: 'FULL_TIME' },
    status: { type: String, enum: ['ACTIVE', 'ON_LEAVE', 'INACTIVE'], default: 'ACTIVE' },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

teacherSchema.index({ institutionId: 1, employeeNumber: 1 }, { unique: true });
teacherSchema.index({ institutionId: 1, departmentId: 1 });

export const Teacher = mongoose.model<ITeacher>('Teacher', teacherSchema);
