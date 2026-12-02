import mongoose, { Schema, Document } from 'mongoose';

export interface IAuditLog extends Document {
  userId?: mongoose.Types.ObjectId | null;
  userEmail?: string;
  role?: string;
  institutionId?: mongoose.Types.ObjectId | null;
  action: string;
  module: string;
  resourceId?: string;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    userEmail: { type: String },
    role: { type: String },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', default: null },
    action: { type: String, required: true },
    module: { type: String, required: true },
    resourceId: { type: String },
    previousValues: { type: Schema.Types.Mixed },
    newValues: { type: Schema.Types.Mixed },
    ipAddress: { type: String },
    userAgent: { type: String },
  },
  { timestamps: true }
);

auditLogSchema.index({ institutionId: 1, createdAt: -1 });
auditLogSchema.index({ module: 1, createdAt: -1 });

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', auditLogSchema);

export interface IReportExport extends Document {
  institutionId?: mongoose.Types.ObjectId | null;
  exportedBy: mongoose.Types.ObjectId;
  reportType: string;
  format: 'CSV' | 'XLSX';
  filters?: Record<string, unknown>;
  rowCount: number;
}

const reportExportSchema = new Schema<IReportExport>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', default: null },
    exportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reportType: { type: String, required: true },
    format: { type: String, enum: ['CSV', 'XLSX'], required: true },
    filters: { type: Schema.Types.Mixed },
    rowCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const ReportExport = mongoose.model<IReportExport>('ReportExport', reportExportSchema);
