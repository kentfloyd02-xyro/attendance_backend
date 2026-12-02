import mongoose, { Schema, Document } from 'mongoose';

export interface IAcademicYear extends Document {
  institutionId: mongoose.Types.ObjectId;
  name: string;
  startDate: Date;
  endDate: Date;
  isCurrent: boolean;
  isActive: boolean;
}

const academicYearSchema = new Schema<IAcademicYear>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    name: { type: String, required: true, trim: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    isCurrent: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

academicYearSchema.index({ institutionId: 1, name: 1 }, { unique: true });

export const AcademicYear = mongoose.model<IAcademicYear>('AcademicYear', academicYearSchema);

export interface ISemester extends Document {
  institutionId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  name: string;
  termNumber: number;
  startDate: Date;
  endDate: Date;
  isCurrent: boolean;
  isActive: boolean;
}

const semesterSchema = new Schema<ISemester>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    name: { type: String, required: true, trim: true },
    termNumber: { type: Number, required: true, min: 1, max: 3 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    isCurrent: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

semesterSchema.index({ institutionId: 1, academicYearId: 1, termNumber: 1 }, { unique: true });

export const Semester = mongoose.model<ISemester>('Semester', semesterSchema);

export interface IRoom extends Document {
  institutionId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  building: string;
  floor?: string;
  capacity: number;
  type: 'LECTURE' | 'LABORATORY' | 'AUDITORIUM';
  isActive: boolean;
}

const roomSchema = new Schema<IRoom>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    building: { type: String, required: true, trim: true },
    floor: { type: String },
    capacity: { type: Number, default: 45 },
    type: { type: String, enum: ['LECTURE', 'LABORATORY', 'AUDITORIUM'], default: 'LECTURE' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

roomSchema.index({ institutionId: 1, code: 1 }, { unique: true });

export const Room = mongoose.model<IRoom>('Room', roomSchema);
