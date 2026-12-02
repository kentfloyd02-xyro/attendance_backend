import mongoose, { Schema, Document } from 'mongoose';

export interface IYearLevel extends Document {
  institutionId: mongoose.Types.ObjectId;
  name: string;
  levelNumber: number;
  isActive: boolean;
}

const yearLevelSchema = new Schema<IYearLevel>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    name: { type: String, required: true, trim: true },
    levelNumber: { type: Number, required: true, min: 1, max: 6 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

yearLevelSchema.index({ institutionId: 1, levelNumber: 1 }, { unique: true });

export const YearLevel = mongoose.model<IYearLevel>('YearLevel', yearLevelSchema);

export interface ISection extends Document {
  institutionId: mongoose.Types.ObjectId;
  programId: mongoose.Types.ObjectId;
  yearLevelId: mongoose.Types.ObjectId;
  name: string;
  code: string;
  capacity: number;
  adviserTeacherId?: mongoose.Types.ObjectId | null;
  isActive: boolean;
  isDeleted: boolean;
}

const sectionSchema = new Schema<ISection>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    programId: { type: Schema.Types.ObjectId, ref: 'Program', required: true },
    yearLevelId: { type: Schema.Types.ObjectId, ref: 'YearLevel', required: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    capacity: { type: Number, default: 45 },
    adviserTeacherId: { type: Schema.Types.ObjectId, ref: 'Teacher', default: null },
    isActive: { type: Boolean, default: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

sectionSchema.index({ institutionId: 1, code: 1 }, { unique: true });
sectionSchema.index({ institutionId: 1, programId: 1, yearLevelId: 1 });

export const Section = mongoose.model<ISection>('Section', sectionSchema);
