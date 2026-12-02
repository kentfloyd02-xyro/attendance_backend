import { AttendanceDevice, DeviceLog } from '../attendance/attendance.model.js';

export interface RfidReaderStatus {
  deviceCode: string;
  name: string;
  type: 'RFID_USB' | 'RFID_NETWORK';
  status: 'CONNECTED' | 'DISCONNECTED' | 'MAINTENANCE';
  lastHeartbeatAt: Date | null;
  message: string;
}

export interface IRfidAdapter {
  getReaderStatus(institutionId: string, deviceCode?: string): Promise<RfidReaderStatus[]>;
  registerHeartbeat(institutionId: string, deviceCode: string): Promise<void>;
}

/**
 * Hardware-ready RFID Adapter.
 * Does NOT fabricate hardware scans when no physical reader is connected.
 * Physical USB/Network RFID readers can POST payloads to /api/v1/scanning/rfid
 * with a valid deviceCode & hardware secret, which routes into the same
 * centralized attendanceEngine.processScan() pipeline as QR scans.
 */
export class StandardRfidAdapter implements IRfidAdapter {
  async getReaderStatus(institutionId: string, deviceCode?: string): Promise<RfidReaderStatus[]> {
    const query: Record<string, unknown> = {
      institutionId,
      type: { $in: ['RFID_USB', 'RFID_NETWORK'] },
    };
    if (deviceCode) query.deviceCode = deviceCode;

    const devices = await AttendanceDevice.find(query).lean();
    return devices.map((d) => ({
      deviceCode: d.deviceCode,
      name: d.name,
      type: d.type as 'RFID_USB' | 'RFID_NETWORK',
      status: d.status,
      lastHeartbeatAt: d.lastHeartbeatAt || null,
      message:
        d.status === 'CONNECTED'
          ? 'Reader online and ready'
          : 'No physical RFID reader connected. Connect hardware bridge to enable.',
    }));
  }

  async registerHeartbeat(institutionId: string, deviceCode: string): Promise<void> {
    const device = await AttendanceDevice.findOneAndUpdate(
      { institutionId, deviceCode },
      { $set: { status: 'CONNECTED', lastHeartbeatAt: new Date() } },
      { new: true }
    );
    if (device) {
      await DeviceLog.create({
        institutionId,
        deviceId: device._id,
        event: 'HEARTBEAT',
        details: 'RFID reader heartbeat received',
      });
    }
  }
}

export const rfidAdapter = new StandardRfidAdapter();
