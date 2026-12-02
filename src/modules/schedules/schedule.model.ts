import mongoose, { Schema, Document } from 'mongoose';

export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';

export interface IClassSchedule extends Document {
  institutionId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  semesterId: mongoose.Types.ObjectId;
  subjectId: mongoose.Types.ObjectId;
  sectionId: mongoose.Types.ObjectId;
  teacherId: mongoose.Types.ObjectId;
  roomId: mongoose.Types.ObjectId;
  dayOfWeek: DayOfWeek;
  startTime: string; // HH:mm 24h
  endTime: string;   // HH:mm 24h
  isActive: boolean;
}

const classScheduleSchema = new Schema<IClassSchedule>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'Teacher', required: true },
    roomId: { type: Schema.Types.ObjectId, ref: 'Room', required: true },
    dayOfWeek: {
      type: String,
      enum: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'],
      required: true,
    },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

classScheduleSchema.index({ institutionId: 1, sectionId: 1, dayOfWeek: 1 });
classScheduleSchema.index({ institutionId: 1, teacherId: 1, dayOfWeek: 1 });

export const ClassSchedule = mongoose.model<IClassSchedule>('ClassSchedule', classScheduleSchema);
