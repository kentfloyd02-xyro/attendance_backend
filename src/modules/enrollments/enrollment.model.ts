import mongoose, { Schema, Document } from 'mongoose';

export interface IEnrollment extends Document {
  institutionId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  semesterId: mongoose.Types.ObjectId;
  programId: mongoose.Types.ObjectId;
  yearLevelId: mongoose.Types.ObjectId;
  sectionId: mongoose.Types.ObjectId;
  status: 'ACTIVE' | 'DROPPED' | 'COMPLETED';
  enrolledAt: Date;
}

const enrollmentSchema = new Schema<IEnrollment>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    programId: { type: Schema.Types.ObjectId, ref: 'Program', required: true },
    yearLevelId: { type: Schema.Types.ObjectId, ref: 'YearLevel', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    status: { type: String, enum: ['ACTIVE', 'DROPPED', 'COMPLETED'], default: 'ACTIVE' },
    enrolledAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

enrollmentSchema.index({ institutionId: 1, studentId: 1, academicYearId: 1, semesterId: 1 }, { unique: true });

export const Enrollment = mongoose.model<IEnrollment>('Enrollment', enrollmentSchema);

export interface ISubjectEnrollment extends Document {
  institutionId: mongoose.Types.ObjectId;
  enrollmentId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  subjectId: mongoose.Types.ObjectId;
  sectionId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  semesterId: mongoose.Types.ObjectId;
  status: 'ENROLLED' | 'DROPPED' | 'COMPLETED';
}

const subjectEnrollmentSchema = new Schema<ISubjectEnrollment>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    enrollmentId: { type: Schema.Types.ObjectId, ref: 'Enrollment', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    status: { type: String, enum: ['ENROLLED', 'DROPPED', 'COMPLETED'], default: 'ENROLLED' },
  },
  { timestamps: true }
);

subjectEnrollmentSchema.index(
  { institutionId: 1, studentId: 1, subjectId: 1, academicYearId: 1, semesterId: 1 },
  { unique: true }
);
subjectEnrollmentSchema.index({ institutionId: 1, subjectId: 1, sectionId: 1 });

export const SubjectEnrollment = mongoose.model<ISubjectEnrollment>('SubjectEnrollment', subjectEnrollmentSchema);

export interface ITeachingAssignment extends Document {
  institutionId: mongoose.Types.ObjectId;
  teacherId: mongoose.Types.ObjectId;
  subjectId: mongoose.Types.ObjectId;
  sectionId: mongoose.Types.ObjectId;
  academicYearId: mongoose.Types.ObjectId;
  semesterId: mongoose.Types.ObjectId;
  isActive: boolean;
}

const teachingAssignmentSchema = new Schema<ITeachingAssignment>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: 'Teacher', required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    semesterId: { type: Schema.Types.ObjectId, ref: 'Semester', required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

teachingAssignmentSchema.index(
  { institutionId: 1, teacherId: 1, subjectId: 1, sectionId: 1, academicYearId: 1, semesterId: 1 },
  { unique: true }
);

export const TeachingAssignment = mongoose.model<ITeachingAssignment>('TeachingAssignment', teachingAssignmentSchema);
