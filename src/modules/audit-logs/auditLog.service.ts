import { Request } from 'express';
import { AuditLog } from './auditLog.model.js';

export interface AuditLogInput {
  userId?: string | null;
  userEmail?: string;
  role?: string;
  institutionId?: string | null;
  action: string;
  module: string;
  resourceId?: string;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  req?: Request;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    await AuditLog.create({
      userId: input.userId || null,
      userEmail: input.userEmail,
      role: input.role,
      institutionId: input.institutionId || null,
      action: input.action,
      module: input.module,
      resourceId: input.resourceId,
      previousValues: input.previousValues,
      newValues: input.newValues,
      ipAddress: input.req?.ip || input.req?.socket?.remoteAddress,
      userAgent: input.req?.headers['user-agent'],
    });
  } catch (err) {
    // Audit logging should not crash the primary operation, but should be logged
    console.error('AuditLog write failed:', err);
  }
}
