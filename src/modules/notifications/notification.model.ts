import mongoose, { Schema, Document } from 'mongoose';

export interface IGuardian extends Document {
  institutionId: mongoose.Types.ObjectId;
  fullName: string;
  relationship: string;
  email?: string;
  phone?: string;
  preferredChannel: 'EMAIL' | 'SMS' | 'BOTH';
}

const guardianSchema = new Schema<IGuardian>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    fullName: { type: String, required: true, trim: true },
    relationship: { type: String, default: 'Parent' },
    email: { type: String, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    preferredChannel: { type: String, enum: ['EMAIL', 'SMS', 'BOTH'], default: 'EMAIL' },
  },
  { timestamps: true }
);

export const Guardian = mongoose.model<IGuardian>('Guardian', guardianSchema);

export interface IStudentGuardian extends Document {
  institutionId: mongoose.Types.ObjectId;
  studentId: mongoose.Types.ObjectId;
  guardianId: mongoose.Types.ObjectId;
  isPrimary: boolean;
}

const studentGuardianSchema = new Schema<IStudentGuardian>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    guardianId: { type: Schema.Types.ObjectId, ref: 'Guardian', required: true },
    isPrimary: { type: Boolean, default: true },
  },
  { timestamps: true }
);

studentGuardianSchema.index({ studentId: 1, guardianId: 1 }, { unique: true });

export const StudentGuardian = mongoose.model<IStudentGuardian>('StudentGuardian', studentGuardianSchema);

export interface INotification extends Document {
  institutionId?: mongoose.Types.ObjectId | null;
  recipientUserId: mongoose.Types.ObjectId;
  category:
    | 'ATTENDANCE_UPDATE'
    | 'ABSENCE_ALERT'
    | 'LATE_ALERT'
    | 'EXCUSE_UPDATE'
    | 'SCHEDULE_UPDATE'
    | 'ANNOUNCEMENT'
    | 'SYSTEM';
  title: string;
  message: string;
  isRead: boolean;
  readAt?: Date | null;
  metadata?: Record<string, unknown>;
}

const notificationSchema = new Schema<INotification>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', default: null },
    recipientUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    category: {
      type: String,
      enum: [
        'ATTENDANCE_UPDATE',
        'ABSENCE_ALERT',
        'LATE_ALERT',
        'EXCUSE_UPDATE',
        'SCHEDULE_UPDATE',
        'ANNOUNCEMENT',
        'SYSTEM',
      ],
      required: true,
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });

export const Notification = mongoose.model<INotification>('Notification', notificationSchema);

export interface INotificationDelivery extends Document {
  institutionId: mongoose.Types.ObjectId;
  guardianId?: mongoose.Types.ObjectId | null;
  studentId?: mongoose.Types.ObjectId | null;
  channel: 'EMAIL' | 'SMS';
  recipientAddress: string;
  subject: string;
  body: string;
  status: 'PENDING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'NOT_CONFIGURED';
  providerResponse?: string;
  sentAt?: Date | null;
}

const notificationDeliverySchema = new Schema<INotificationDelivery>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    guardianId: { type: Schema.Types.ObjectId, ref: 'Guardian', default: null },
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', default: null },
    channel: { type: String, enum: ['EMAIL', 'SMS'], required: true },
    recipientAddress: { type: String, required: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    status: {
      type: String,
      enum: ['PENDING', 'SENT', 'DELIVERED', 'FAILED', 'NOT_CONFIGURED'],
      default: 'PENDING',
    },
    providerResponse: { type: String },
    sentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const NotificationDelivery = mongoose.model<INotificationDelivery>(
  'NotificationDelivery',
  notificationDeliverySchema
);
