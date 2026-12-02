import { Router, Request, Response } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { enforceInstitutionScope, requirePermission } from '../../middleware/rbac.middleware.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import {
  Notification,
  Guardian,
  StudentGuardian,
  NotificationDelivery,
} from './notification.model.js';
import { sendEmail } from '../../services/email.service.js';
import { ApiError } from '../../utils/apiError.js';

const router = Router();
router.use(authenticate);

// In-app notifications for current user
router.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const items = await Notification.find({ recipientUserId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const unreadCount = await Notification.countDocuments({
      recipientUserId: req.user!.id,
      isRead: false,
    });
    return sendSuccess(res, { items, unreadCount });
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req: Request, res: Response) => {
    const item = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipientUserId: req.user!.id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    );
    if (!item) throw ApiError.notFound('Notification not found');
    return sendSuccess(res, item);
  })
);

router.post(
  '/read-all',
  asyncHandler(async (req: Request, res: Response) => {
    await Notification.updateMany(
      { recipientUserId: req.user!.id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    return sendSuccess(res, null, 'All notifications marked as read');
  })
);

// Guardian & Parent Notification Management (Admin / School Admin)
router.get(
  '/guardians',
  enforceInstitutionScope,
  requirePermission(PERMISSIONS.GUARDIANS_MANAGE),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = req.scopedInstitutionId;
    if (!institutionId) throw ApiError.badRequest('institutionId is required');
    const links = await StudentGuardian.find({ institutionId })
      .populate({
        path: 'studentId',
        populate: { path: 'userId', select: 'firstName lastName' },
      })
      .populate('guardianId')
      .lean();
    return sendSuccess(res, links);
  })
);

router.get(
  '/deliveries',
  enforceInstitutionScope,
  requirePermission(PERMISSIONS.NOTIFICATIONS_SEND),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = req.scopedInstitutionId;
    if (!institutionId) throw ApiError.badRequest('institutionId is required');
    const deliveries = await NotificationDelivery.find({ institutionId })
      .populate('guardianId', 'fullName email phone')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return sendSuccess(res, deliveries);
  })
);

router.post(
  '/parent-dispatch',
  enforceInstitutionScope,
  requirePermission(PERMISSIONS.NOTIFICATIONS_SEND),
  asyncHandler(async (req: Request, res: Response) => {
    const institutionId = req.scopedInstitutionId;
    if (!institutionId) throw ApiError.badRequest('institutionId is required');

    const { guardianId, studentId, channel, subject, body } = req.body;
    const guardian = await Guardian.findOne({ _id: guardianId, institutionId });
    if (!guardian) throw ApiError.notFound('Guardian not found');

    if (channel === 'EMAIL') {
      if (!guardian.email) throw ApiError.badRequest('Guardian does not have an email address');
      const mailRes = await sendEmail(guardian.email, subject, `<p>${body}</p>`);
      const status = mailRes.sent ? 'SENT' : !mailRes.configured ? 'NOT_CONFIGURED' : 'FAILED';

      const delivery = await NotificationDelivery.create({
        institutionId,
        guardianId: guardian._id,
        studentId: studentId || null,
        channel: 'EMAIL',
        recipientAddress: guardian.email,
        subject,
        body,
        status,
        providerResponse: mailRes.messageId || mailRes.error,
        sentAt: mailRes.sent ? new Date() : null,
      });

      return sendSuccess(
        res,
        delivery,
        mailRes.sent
          ? 'Email dispatched'
          : 'SMTP not configured; delivery recorded as NOT_CONFIGURED (never falsely marked delivered)',
        201
      );
    }

    // SMS provider adapter placeholder (never falsely marked delivered)
    const delivery = await NotificationDelivery.create({
      institutionId,
      guardianId: guardian._id,
      studentId: studentId || null,
      channel: 'SMS',
      recipientAddress: guardian.phone || 'N/A',
      subject,
      body,
      status: 'NOT_CONFIGURED',
      providerResponse: 'SMS gateway provider credentials not configured',
    });

    return sendSuccess(
      res,
      delivery,
      'SMS provider not configured; logged as NOT_CONFIGURED',
      201
    );
  })
);

export default router;
