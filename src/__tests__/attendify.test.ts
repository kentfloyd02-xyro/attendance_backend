import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { createApp } from '../app.js';
import { seedDatabase } from '../database/seed.js';
import { AttendanceSession } from '../modules/attendance-sessions/attendanceSession.model.js';
import { AttendanceRecord, AttendanceCorrection } from '../modules/attendance/attendance.model.js';
import { Student } from '../modules/students/student.model.js';
import { Subject } from '../modules/subjects/subject.model.js';
import { Section } from '../modules/sections/section.model.js';
import { Teacher } from '../modules/teachers/teacher.model.js';
import { AcademicYear, Semester } from '../modules/academics/academicTerm.model.js';
import { ExcuseSlip } from '../modules/excuses/excuse.model.js';
import { processScan, recalculateDailySummary } from '../modules/attendance/attendanceEngine.service.js';

let mongoServer: MongoMemoryServer;
const app = createApp();
let instId: string;
let secondInstId: string;

async function loginAs(email: string, password = 'Attendify@2026!') {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return agent;
}

describe('ATTENDIFY Full-Stack RBAC & Attendance Engine Tests', () => {
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({
      binary: { version: '4.4.29' },
    });
    await connectDatabase(mongoServer.getUri());
    const seeded = await seedDatabase();
    // Run seed twice to verify idempotency
    await seedDatabase();
    instId = seeded.institutionId;
    secondInstId = seeded.secondInstitutionId;
  }, 900000);

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer?.stop();
  });

  it('6. Rejects unauthorized API requests with 401', async () => {
    const res = await request(app).get('/api/v1/institutions');
    expect(res.status).toBe(401);
  });

  it('1. Super Admin is not restricted to a single institution', async () => {
    const superAdmin = await loginAs('superadmin@attendify.edu.ph');
    const res = await superAdmin.get('/api/v1/institutions');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(2);
  });

  it('2. School Admin cannot access another institution’s data (403)', async () => {
    const schoolAdmin = await loginAs('schooladmin@bcp.edu.ph');
    const res = await schoolAdmin.get(`/api/v1/academics/departments?institutionId=${secondInstId}`);
    expect(res.status).toBe(403);
  });

  it('3. Admin cannot access global institution management (403)', async () => {
    const admin = await loginAs('admin@bcp.edu.ph');
    const res = await admin.post('/api/v1/institutions').send({
      name: 'Unauthorized School',
      code: 'UNAUTH',
      address: 'Manila',
      email: 'a@b.com',
    });
    expect(res.status).toBe(403);
  });

  it('4. Teacher cannot access unassigned class roster (403)', async () => {
    const teacher = await loginAs('teacher@bcp.edu.ph');
    const otherTeacher = await Teacher.findOne({ employeeNumber: 'BCP-FAC-002' });
    const otherSession = await AttendanceSession.create({
      institutionId: instId,
      academicYearId: (await AcademicYear.findOne({ institutionId: instId }))!._id,
      semesterId: (await Semester.findOne({ institutionId: instId }))!._id,
      subjectId: (await Subject.findOne({ code: 'CS-201' }))!._id,
      sectionId: (await Section.findOne({ code: 'BSCS-2A' }))!._id,
      teacherId: otherTeacher!._id,
      date: '2026-12-02',
      startTime: new Date(),
      endTime: new Date(Date.now() + 3600000),
      timeInOpensAt: new Date(),
      lateAfter: new Date(Date.now() + 900000),
      absenceCutoffAt: new Date(Date.now() + 2700000),
      status: 'OPEN',
      createdBy: otherTeacher!.userId,
    });

    const res = await teacher.get(`/api/v1/attendance/sessions/${otherSession._id}/roster`);
    expect(res.status).toBe(403);
  });

  it('5. Student cannot access another student’s information (403)', async () => {
    const studentAgent = await loginAs('student@bcp.edu.ph');
    const otherStudent = await Student.findOne({ studentNumber: '2026-0002' });

    const listRes = await studentAgent.get('/api/v1/people/students');
    expect(listRes.status).toBe(403);

    const summaryRes = await studentAgent.get(`/api/v1/attendance/daily-summary/${otherStudent!._id}`);
    expect(summaryRes.status).toBe(403);
  });

  it('7 & 8 & 11. Duplicate QR scan prevented, invalid enrollment rejected, time-out before time-in rejected', async () => {
    const admin = await loginAs('admin@bcp.edu.ph');
    const session = await AttendanceSession.findOne({
      institutionId: instId,
      sectionId: (await Section.findOne({ code: 'BSIT-1A' }))!._id,
      status: 'OPEN',
    });

    // Time-out before time-in for 2026-0003 (Kevin Ramos)
    const earlyOut = await admin.post('/api/v1/attendance/scanning/qr').send({
      sessionId: String(session!._id),
      identifier: 'BCP-QR-2026-0003',
      direction: 'TIME_OUT',
    });
    expect(earlyOut.status).toBe(400);

    // Valid time-in for 2026-0003
    const firstIn = await admin.post('/api/v1/attendance/scanning/qr').send({
      sessionId: String(session!._id),
      identifier: 'BCP-QR-2026-0003',
      direction: 'TIME_IN',
    });
    expect(firstIn.status).toBe(200);

    // Duplicate time-in rejected (409)
    const dupIn = await admin.post('/api/v1/attendance/scanning/qr').send({
      sessionId: String(session!._id),
      identifier: 'BCP-QR-2026-0003',
      direction: 'TIME_IN',
    });
    expect(dupIn.status).toBe(409);

    // Invalid enrollment (BSBA student 2026-0005 scanning into BSIT-1A session)
    const notEnrolled = await admin.post('/api/v1/attendance/scanning/qr').send({
      sessionId: String(session!._id),
      identifier: 'BCP-QR-2026-0005',
      direction: 'TIME_IN',
    });
    expect(notEnrolled.status).toBe(400);
  });

  it('9. Late detection follows configured thresholds', async () => {
    const session = await AttendanceSession.findOne({
      institutionId: instId,
      sectionId: (await Section.findOne({ code: 'BSCS-2A' }))!._id,
    });
    const bscsStudent = await Student.findOne({ studentNumber: '2026-0004' });

    const lateScanTime = new Date(session!.lateAfter.getTime() + 5 * 60000);
    const result = await processScan({
      institutionId: instId,
      sessionId: String(session!._id),
      identifier: bscsStudent!.qrCodeToken,
      identifierType: 'QR',
      direction: 'TIME_IN',
      actorUserId: String(bscsStudent!.userId),
      scanTime: lateScanTime,
    });
    expect(result.status).toBe('LATE');
  });

  it('10. Absence detection runs idempotently without creating duplicate records', async () => {
    const admin = await loginAs('admin@bcp.edu.ph');
    const session = await AttendanceSession.findOne({
      institutionId: instId,
      sectionId: (await Section.findOne({ code: 'BSIT-1A' }))!._id,
      status: 'OPEN',
    });

    const run1 = await admin.post(`/api/v1/attendance/sessions/${session!._id}/process-absences`);
    expect(run1.status).toBe(200);

    const run2 = await admin.post(`/api/v1/attendance/sessions/${session!._id}/process-absences`);
    expect(run2.status).toBe(200);
    expect(run2.body.data.markedAbsentCount).toBe(0);
  });

  it('12. Manual corrections preserve historical values', async () => {
    const admin = await loginAs('admin@bcp.edu.ph');
    const session = await AttendanceSession.findOne({
      institutionId: instId,
      sectionId: (await Section.findOne({ code: 'BSIT-1A' }))!._id,
      status: 'OPEN',
    });
    const student2 = await Student.findOne({ studentNumber: '2026-0002' });

    const res = await admin.post('/api/v1/attendance/manual').send({
      sessionId: String(session!._id),
      studentId: String(student2!._id),
      status: 'PRESENT',
      reason: 'Verified transit delay',
    });
    expect(res.status).toBe(200);

    const correction = await AttendanceCorrection.findOne({ studentId: student2!._id });
    expect(correction).toBeTruthy();
    expect(correction!.previousStatus).toBe('LATE');
    expect(correction!.newStatus).toBe('PRESENT');
  });

  it('13. Excuse slip approval preserves original attendance history', async () => {
    const admin = await loginAs('admin@bcp.edu.ph');
    const slip = await ExcuseSlip.findOne({ institutionId: instId, status: 'PENDING' });
    expect(slip).toBeTruthy();

    const res = await admin.patch(`/api/v1/excuses/${slip!._id}/review`).send({
      status: 'APPROVED',
      reviewRemarks: 'Medical certificate verified',
    });
    expect(res.status).toBe(200);

    const rec = await AttendanceRecord.findOne({
      studentId: slip!.studentId,
      subjectId: slip!.subjectId,
      date: slip!.date,
    });
    expect(rec).toBeTruthy();
    expect(rec!.status).toBe('LATE'); // Original status preserved
    expect(rec!.effectiveStatus).toBe('EXCUSED'); // Effective reporting status updated
  });

  it('14 & 15. Upcoming classes are not counted as absences and daily summaries calculate accurately', async () => {
    const student = await Student.findOne({ studentNumber: '2026-0001' });
    const subj2 = await Subject.findOne({ code: 'IT-202' });
    const ay = await AcademicYear.findOne({ institutionId: instId });
    const sem = await Semester.findOne({ institutionId: instId });
    const teacher = await Teacher.findOne({ employeeNumber: 'BCP-FAC-001' });

    const todayStr = new Date().toISOString().slice(0, 10);
    await AttendanceSession.create({
      institutionId: instId,
      academicYearId: ay!._id,
      semesterId: sem!._id,
      subjectId: subj2!._id,
      sectionId: student!.sectionId,
      teacherId: teacher!._id,
      date: todayStr,
      startTime: new Date(Date.now() + 7200000),
      endTime: new Date(Date.now() + 10800000),
      timeInOpensAt: new Date(Date.now() + 6600000),
      lateAfter: new Date(Date.now() + 8100000),
      absenceCutoffAt: new Date(Date.now() + 9900000),
      status: 'SCHEDULED',
      createdBy: teacher!.userId,
    });

    const summary = await recalculateDailySummary(instId, String(student!._id), todayStr);
    expect(summary).toBeTruthy();
    expect(summary!.upcomingSessions).toBeGreaterThanOrEqual(1);
    expect(summary!.absentCount).toBe(0);
  });

  it('16. CSV and Excel exports contain filtered attendance data', async () => {
    const admin = await loginAs('admin@bcp.edu.ph');

    const csvRes = await admin.get('/api/v1/reports/export?format=CSV');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('StudentNumber');

    const xlsxRes = await admin.get('/api/v1/reports/export?format=XLSX');
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toContain('spreadsheetml.sheet');
  });
});
