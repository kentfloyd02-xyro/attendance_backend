import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { env } from '../config/env.js';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, ROLES, RoleName } from '../config/permissions.js';
import { Permission } from '../modules/permissions/permission.model.js';
import { Role } from '../modules/roles/role.model.js';
import { User } from '../modules/users/user.model.js';
import { Institution } from '../modules/institutions/institution.model.js';
import { Department } from '../modules/departments/department.model.js';
import { Program } from '../modules/programs/program.model.js';
import { YearLevel, Section } from '../modules/sections/section.model.js';
import { AcademicYear, Semester, Room } from '../modules/academics/academicTerm.model.js';
import { Teacher } from '../modules/teachers/teacher.model.js';
import { Student } from '../modules/students/student.model.js';
import { Subject } from '../modules/subjects/subject.model.js';
import { Enrollment, SubjectEnrollment, TeachingAssignment } from '../modules/enrollments/enrollment.model.js';
import { ClassSchedule } from '../modules/schedules/schedule.model.js';
import { AttendanceSettings, AttendanceSession } from '../modules/attendance-sessions/attendanceSession.model.js';
import { AttendanceRecord, AttendanceDevice, TeacherAttendanceRecord } from '../modules/attendance/attendance.model.js';
import { ExcuseSlip } from '../modules/excuses/excuse.model.js';
import { AwardType } from '../modules/awards/award.model.js';
import { Guardian, StudentGuardian, Notification } from '../modules/notifications/notification.model.js';
import { AuditLog } from '../modules/audit-logs/auditLog.model.js';

export async function seedDatabase(): Promise<{
  institutionId: string;
  secondInstitutionId: string;
  counts: {
    institutions: number;
    departments: number;
    programs: number;
    sections: number;
    subjects: number;
    teachers: number;
    students: number;
    sessions: number;
    attendanceRecords: number;
  };
  demoAccounts: Array<{ role: string; email: string; password: string }>;
}> {
  // 1. Seed Permissions
  const permissionEntries = Object.entries(PERMISSIONS).map(([key, code]) => {
    const [moduleName] = code.split('.');
    return {
      code,
      name: key.replace(/_/g, ' '),
      module: moduleName,
      description: `Permission to ${code.replace('.', ' ')}`,
    };
  });

  for (const perm of permissionEntries) {
    await Permission.updateOne({ code: perm.code }, { $set: perm }, { upsert: true });
  }

  // 2. Seed System Roles
  const roleDisplayMap: Record<RoleName, string> = {
    SUPER_ADMIN: 'Super Administrator',
    SCHOOL_ADMIN: 'School Administrator',
    ADMIN: 'Attendance Administrator',
    TEACHER: 'Faculty / Teacher',
    STUDENT: 'Student',
  };

  const roleMap = new Map<string, string>();
  for (const roleName of Object.values(ROLES)) {
    const doc = await Role.findOneAndUpdate(
      { name: roleName, institutionId: null },
      {
        $set: {
          name: roleName,
          displayName: roleDisplayMap[roleName],
          permissions: DEFAULT_ROLE_PERMISSIONS[roleName],
          isSystem: true,
          institutionId: null,
        },
      },
      { upsert: true, new: true }
    );
    roleMap.set(roleName, String(doc._id));
  }

  // 3. Seed Institutions
  const bcp = await Institution.findOneAndUpdate(
    { code: 'BCP' },
    {
      $set: {
        name: 'Bestlink College of the Philippines',
        code: 'BCP',
        shortName: 'Bestlink College',
        address: '1071 Brgy. Kaligayahan, Quirino Highway, Novaliches',
        city: 'Quezon City',
        province: 'Metro Manila',
        email: 'info@bcp.edu.ph',
        phone: '(02) 8442-8601',
        website: 'https://bcp.edu.ph',
        status: 'ACTIVE',
        subscriptionPlan: 'ENTERPRISE',
      },
    },
    { upsert: true, new: true }
  );

  const secondInst = await Institution.findOneAndUpdate(
    { code: 'NU-MNL' },
    {
      $set: {
        name: 'Metro Manila Institute of Technology',
        code: 'NU-MNL',
        shortName: 'MMIT',
        address: 'Sampaloc, Manila',
        city: 'Manila',
        province: 'Metro Manila',
        email: 'admin@mmit.edu.ph',
        phone: '(02) 8712-1900',
        status: 'ACTIVE',
        subscriptionPlan: 'PRO',
      },
    },
    { upsert: true, new: true }
  );

  await Institution.findOneAndUpdate(
    { code: 'NQC-COL' },
    {
      $set: {
        name: 'Novaliches Polytechnic College',
        code: 'NQC-COL',
        shortName: 'NPC',
        address: 'Quirino Highway, Novaliches',
        city: 'Quezon City',
        province: 'Metro Manila',
        email: 'registrar@npc.edu.ph',
        phone: '(02) 8936-1120',
        status: 'ACTIVE',
        subscriptionPlan: 'STANDARD',
      },
    },
    { upsert: true, new: true }
  );

  const passwordHash = await bcrypt.hash(env.seedDefaultPassword, 10);

  async function upsertUser(data: {
    email: string;
    firstName: string;
    lastName: string;
    middleName?: string;
    role: RoleName;
    institutionId: string | null;
    phone?: string;
  }) {
    return User.findOneAndUpdate(
      { email: data.email.toLowerCase() },
      {
        $setOnInsert: { passwordHash },
        $set: {
          firstName: data.firstName,
          lastName: data.lastName,
          middleName: data.middleName,
          role: data.role,
          roleId: roleMap.get(data.role),
          institutionId: data.institutionId,
          status: 'ACTIVE',
          phone: data.phone,
          isDeleted: false,
        },
      },
      { upsert: true, new: true }
    );
  }

  // 4. Core Demo Accounts for all 5 roles
  await upsertUser({
    email: 'superadmin@attendify.edu.ph',
    firstName: 'Rafael',
    lastName: 'Mendoza',
    role: ROLES.SUPER_ADMIN,
    institutionId: null,
    phone: '+63 917 100 0001',
  });

  await upsertUser({
    email: 'schooladmin@bcp.edu.ph',
    firstName: 'Marisol',
    lastName: 'Villanueva',
    role: ROLES.SCHOOL_ADMIN,
    institutionId: String(bcp._id),
    phone: '+63 917 100 0002',
  });

  await upsertUser({
    email: 'schooladmin@mmit.edu.ph',
    firstName: 'Eduardo',
    lastName: 'Soriano',
    role: ROLES.SCHOOL_ADMIN,
    institutionId: String(secondInst._id),
    phone: '+63 917 100 0099',
  });

  const adminUser = await upsertUser({
    email: 'admin@bcp.edu.ph',
    firstName: 'Clarissa',
    lastName: 'Bautista',
    role: ROLES.ADMIN,
    institutionId: String(bcp._id),
    phone: '+63 917 100 0003',
  });

  // 5. Attendance Settings
  await AttendanceSettings.findOneAndUpdate(
    { institutionId: bcp._id },
    {
      $setOnInsert: {
        gracePeriodMinutes: 10,
        lateThresholdMinutes: 15,
        absenceCutoffMinutes: 45,
        allowTimeOut: true,
        minMinutesBeforeTimeOut: 10,
        allowTeacherSessionCreation: true,
        allowTeacherExcuseReview: true,
        excusedCountsAsPresentForAwards: false,
        lateCountsAgainstPerfectAttendance: true,
        autoMarkAbsentEnabled: true,
      },
    },
    { upsert: true, new: true }
  );

  // 6. Departments
  const ccsDept = await Department.findOneAndUpdate(
    { institutionId: bcp._id, code: 'CCS' },
    {
      $set: {
        name: 'College of Computer Studies',
        description: 'Information Technology and Computer Science programs',
        headName: 'Dr. Danilo Reyes',
      },
    },
    { upsert: true, new: true }
  );

  const cbaDept = await Department.findOneAndUpdate(
    { institutionId: bcp._id, code: 'CBA' },
    {
      $set: {
        name: 'College of Business Administration',
        description: 'Business, Marketing, and Management programs',
        headName: 'Prof. Elena Pascual',
      },
    },
    { upsert: true, new: true }
  );

  const coeDept = await Department.findOneAndUpdate(
    { institutionId: bcp._id, code: 'COE' },
    {
      $set: {
        name: 'College of Education',
        description: 'Elementary and Secondary Education programs',
        headName: 'Dr. Teresita Macapagal',
      },
    },
    { upsert: true, new: true }
  );

  // 7. Programs (BSIT, BSCS, BSBA, BSED)
  const bsit = await Program.findOneAndUpdate(
    { institutionId: bcp._id, code: 'BSIT' },
    { $set: { departmentId: ccsDept._id, name: 'Bachelor of Science in Information Technology', durationYears: 4 } },
    { upsert: true, new: true }
  );

  const bscs = await Program.findOneAndUpdate(
    { institutionId: bcp._id, code: 'BSCS' },
    { $set: { departmentId: ccsDept._id, name: 'Bachelor of Science in Computer Science', durationYears: 4 } },
    { upsert: true, new: true }
  );

  const bsba = await Program.findOneAndUpdate(
    { institutionId: bcp._id, code: 'BSBA' },
    { $set: { departmentId: cbaDept._id, name: 'Bachelor of Science in Business Administration', durationYears: 4 } },
    { upsert: true, new: true }
  );

  const bsed = await Program.findOneAndUpdate(
    { institutionId: bcp._id, code: 'BSED' },
    { $set: { departmentId: coeDept._id, name: 'Bachelor of Secondary Education', durationYears: 4 } },
    { upsert: true, new: true }
  );

  // 8. Year Levels (1st to 4th Year)
  const yearLevels = [];
  const ylNames = ['First Year', 'Second Year', 'Third Year', 'Fourth Year'];
  for (let i = 0; i < ylNames.length; i++) {
    const yl = await YearLevel.findOneAndUpdate(
      { institutionId: bcp._id, levelNumber: i + 1 },
      { $set: { name: ylNames[i], isActive: true } },
      { upsert: true, new: true }
    );
    yearLevels.push(yl);
  }

  // 9. Academic Year & Semester
  const ay = await AcademicYear.findOneAndUpdate(
    { institutionId: bcp._id, name: '2026-2027' },
    {
      $set: {
        startDate: new Date('2026-08-01'),
        endDate: new Date('2027-05-31'),
        isCurrent: true,
        isActive: true,
      },
    },
    { upsert: true, new: true }
  );

  const sem = await Semester.findOneAndUpdate(
    { institutionId: bcp._id, academicYearId: ay._id, termNumber: 1 },
    {
      $set: {
        name: 'First Semester',
        startDate: new Date('2026-08-01'),
        endDate: new Date('2026-12-20'),
        isCurrent: true,
        isActive: true,
      },
    },
    { upsert: true, new: true }
  );

  // 10. Rooms
  const rooms = [];
  const roomDefs = [
    { code: 'MB-301', name: 'Main Building 301', building: 'Main Building', floor: '3rd Floor', type: 'LECTURE' },
    { code: 'CL-204', name: 'Computer Lab 204', building: 'IT Building', floor: '2nd Floor', type: 'LABORATORY' },
    { code: 'MB-402', name: 'Main Building 402', building: 'Main Building', floor: '4th Floor', type: 'LECTURE' },
    { code: 'CL-305', name: 'Computer Lab 305', building: 'IT Building', floor: '3rd Floor', type: 'LABORATORY' },
    { code: 'AUD-01', name: 'BCP Auditorium', building: 'Main Building', floor: '1st Floor', type: 'AUDITORIUM' },
  ];
  for (const r of roomDefs) {
    const room = await Room.findOneAndUpdate(
      { institutionId: bcp._id, code: r.code },
      { $set: { ...r, capacity: 45, isActive: true } },
      { upsert: true, new: true }
    );
    rooms.push(room);
  }

  // 11. Teachers (6 Filipino faculty members)
  const teacherDefs = [
    { email: 'teacher@bcp.edu.ph', firstName: 'Mark Anthony', lastName: 'Santos', empNo: 'BCP-FAC-001', dept: ccsDept._id, spec: 'Web & Mobile Development' },
    { email: 'jenny.delacruz@bcp.edu.ph', firstName: 'Jenny', lastName: 'Dela Cruz', empNo: 'BCP-FAC-002', dept: ccsDept._id, spec: 'Data Structures & Algorithms' },
    { email: 'roberto.magno@bcp.edu.ph', firstName: 'Roberto', lastName: 'Magno', empNo: 'BCP-FAC-003', dept: cbaDept._id, spec: 'Strategic Management' },
    { email: 'carlo.evangelista@bcp.edu.ph', firstName: 'Carlo', lastName: 'Evangelista', empNo: 'BCP-FAC-004', dept: ccsDept._id, spec: 'Database & Cloud Systems' },
    { email: 'maricel.pangilinan@bcp.edu.ph', firstName: 'Maricel', lastName: 'Pangilinan', empNo: 'BCP-FAC-005', dept: coeDept._id, spec: 'Curriculum & Pedagogy' },
    { email: 'allan.villareal@bcp.edu.ph', firstName: 'Allan', lastName: 'Villareal', empNo: 'BCP-FAC-006', dept: cbaDept._id, spec: 'Financial Accounting' },
  ];

  const teachers = [];
  for (const t of teacherDefs) {
    const u = await upsertUser({
      email: t.email,
      firstName: t.firstName,
      lastName: t.lastName,
      role: ROLES.TEACHER,
      institutionId: String(bcp._id),
    });
    const teacher = await Teacher.findOneAndUpdate(
      { institutionId: bcp._id, employeeNumber: t.empNo },
      {
        $set: {
          userId: u._id,
          departmentId: t.dept,
          specialization: t.spec,
          employmentType: 'FULL_TIME',
          status: 'ACTIVE',
        },
      },
      { upsert: true, new: true }
    );
    teachers.push(teacher);
  }

  // 12. Sections (A, B, C across programs & year levels)
  const sectionDefs = [
    { code: 'BSIT-1A', name: 'A', program: bsit._id, yl: yearLevels[0]._id },
    { code: 'BSIT-1B', name: 'B', program: bsit._id, yl: yearLevels[0]._id },
    { code: 'BSIT-2A', name: 'A', program: bsit._id, yl: yearLevels[1]._id },
    { code: 'BSIT-3A', name: 'A', program: bsit._id, yl: yearLevels[2]._id },
    { code: 'BSCS-2A', name: 'A', program: bscs._id, yl: yearLevels[1]._id },
    { code: 'BSBA-1C', name: 'C', program: bsba._id, yl: yearLevels[0]._id },
    { code: 'BSIT-4A', name: 'A', program: bsit._id, yl: yearLevels[3]._id },
    { code: 'BSED-1A', name: 'A', program: bsed._id, yl: yearLevels[0]._id },
  ];
  const sections = [];
  for (let i = 0; i < sectionDefs.length; i++) {
    const s = sectionDefs[i];
    const sec = await Section.findOneAndUpdate(
      { institutionId: bcp._id, code: s.code },
      {
        $set: {
          programId: s.program,
          yearLevelId: s.yl,
          name: s.name,
          capacity: 45,
          adviserTeacherId: teachers[i % teachers.length]._id,
        },
      },
      { upsert: true, new: true }
    );
    sections.push(sec);
  }

  // 13. Subjects
  const subjectDefs = [
    { code: 'IT-101', name: 'Introduction to Computing', dept: ccsDept._id, prog: bsit._id, units: 3 },
    { code: 'IT-202', name: 'Web Systems and Technologies', dept: ccsDept._id, prog: bsit._id, units: 3 },
    { code: 'CS-201', name: 'Data Structures and Algorithms', dept: ccsDept._id, prog: bscs._id, units: 3 },
    { code: 'BA-101', name: 'Principles of Management', dept: cbaDept._id, prog: bsba._id, units: 3 },
    { code: 'IT-301', name: 'Database Management Systems', dept: ccsDept._id, prog: bsit._id, units: 3 },
    { code: 'IT-401', name: 'Capstone Project & Systems Integration', dept: ccsDept._id, prog: bsit._id, units: 3 },
    { code: 'ED-101', name: 'Foundations of Education', dept: coeDept._id, prog: bsed._id, units: 3 },
  ];
  const subjects = [];
  for (const sub of subjectDefs) {
    const s = await Subject.findOneAndUpdate(
      { institutionId: bcp._id, code: sub.code },
      {
        $set: {
          departmentId: sub.dept,
          programId: sub.prog,
          name: sub.name,
          units: sub.units,
          lectureHours: 2,
          labHours: 1,
        },
      },
      { upsert: true, new: true }
    );
    subjects.push(s);
  }

  // 14. Students (18 realistic Filipino students across programs, year levels, and sections)
  const studentDefs = [
    // BSIT-1A (First 3 preserved for core tests)
    { email: 'student@bcp.edu.ph', firstName: 'Juan Carlos', lastName: 'Reyes', studentNo: '2026-0001', qr: 'BCP-QR-2026-0001', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[0]._id, sec: sections[0]._id, guardian: 'Maria Reyes', gEmail: 'maria.reyes@example.com' },
    { email: 'angela.garcia@bcp.edu.ph', firstName: 'Angela Mae', lastName: 'Garcia', studentNo: '2026-0002', qr: 'BCP-QR-2026-0002', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[0]._id, sec: sections[0]._id, guardian: 'Jose Garcia', gEmail: 'jose.garcia@example.com' },
    { email: 'kevin.ramos@bcp.edu.ph', firstName: 'Kevin Joshua', lastName: 'Ramos', studentNo: '2026-0003', qr: 'BCP-QR-2026-0003', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[0]._id, sec: sections[0]._id, guardian: 'Lorna Ramos', gEmail: 'lorna.ramos@example.com' },
    // BSCS-2A
    { email: 'patricia.navarro@bcp.edu.ph', firstName: 'Patricia Anne', lastName: 'Navarro', studentNo: '2026-0004', qr: 'BCP-QR-2026-0004', prog: bscs._id, dept: ccsDept._id, yl: yearLevels[1]._id, sec: sections[4]._id, guardian: 'Ramon Navarro', gEmail: 'ramon.navarro@example.com' },
    // BSBA-1C
    { email: 'christian.aquino@bcp.edu.ph', firstName: 'Christian Paul', lastName: 'Aquino', studentNo: '2026-0005', qr: 'BCP-QR-2026-0005', prog: bsba._id, dept: cbaDept._id, yl: yearLevels[0]._id, sec: sections[5]._id, guardian: 'Teresa Aquino', gEmail: 'teresa.aquino@example.com' },
    // Additional BSIT-1B, 2A, 3A, 4A, BSCS-2A, BSBA-1C, BSED-1A students
    { email: 'bianca.fernandez@bcp.edu.ph', firstName: 'Bianca Nicole', lastName: 'Fernandez', studentNo: '2026-0006', qr: 'BCP-QR-2026-0006', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[0]._id, sec: sections[1]._id, guardian: 'Nelia Fernandez', gEmail: 'nelia.fernandez@example.com' },
    { email: 'gabriel.mendoza@bcp.edu.ph', firstName: 'Gabriel Luis', lastName: 'Mendoza', studentNo: '2026-0007', qr: 'BCP-QR-2026-0007', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[0]._id, sec: sections[1]._id, guardian: 'Arnel Mendoza', gEmail: 'arnel.mendoza@example.com' },
    { email: 'jasmine.tolentino@bcp.edu.ph', firstName: 'Jasmine Rose', lastName: 'Tolentino', studentNo: '2026-0008', qr: 'BCP-QR-2026-0008', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[1]._id, sec: sections[2]._id, guardian: 'Marivic Tolentino', gEmail: 'marivic.tolentino@example.com' },
    { email: 'jericho.castillo@bcp.edu.ph', firstName: 'Jericho', lastName: 'Castillo', studentNo: '2026-0009', qr: 'BCP-QR-2026-0009', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[1]._id, sec: sections[2]._id, guardian: 'Benigno Castillo', gEmail: 'benigno.castillo@example.com' },
    { email: 'kyla.villamor@bcp.edu.ph', firstName: 'Kyla Denise', lastName: 'Villamor', studentNo: '2026-0010', qr: 'BCP-QR-2026-0010', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[2]._id, sec: sections[3]._id, guardian: 'Rowena Villamor', gEmail: 'rowena.villamor@example.com' },
    { email: 'paolo.mercado@bcp.edu.ph', firstName: 'Paolo Miguel', lastName: 'Mercado', studentNo: '2026-0011', qr: 'BCP-QR-2026-0011', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[2]._id, sec: sections[3]._id, guardian: 'Dante Mercado', gEmail: 'dante.mercado@example.com' },
    { email: 'michelle.alvarez@bcp.edu.ph', firstName: 'Michelle Joy', lastName: 'Alvarez', studentNo: '2026-0012', qr: 'BCP-QR-2026-0012', prog: bsit._id, dept: ccsDept._id, yl: yearLevels[3]._id, sec: sections[6]._id, guardian: 'Gina Alvarez', gEmail: 'gina.alvarez@example.com' },
    { email: 'rafael.soriano@bcp.edu.ph', firstName: 'Rafael Adrian', lastName: 'Soriano', studentNo: '2026-0013', qr: 'BCP-QR-2026-0013', prog: bscs._id, dept: ccsDept._id, yl: yearLevels[1]._id, sec: sections[4]._id, guardian: 'Noel Soriano', gEmail: 'noel.soriano@example.com' },
    { email: 'alyssa.pineda@bcp.edu.ph', firstName: 'Alyssa Faith', lastName: 'Pineda', studentNo: '2026-0014', qr: 'BCP-QR-2026-0014', prog: bscs._id, dept: ccsDept._id, yl: yearLevels[1]._id, sec: sections[4]._id, guardian: 'Liza Pineda', gEmail: 'liza.pineda@example.com' },
    { email: 'dennis.corpuz@bcp.edu.ph', firstName: 'Dennis Ryan', lastName: 'Corpuz', studentNo: '2026-0015', qr: 'BCP-QR-2026-0015', prog: bsba._id, dept: cbaDept._id, yl: yearLevels[0]._id, sec: sections[5]._id, guardian: 'Mila Corpuz', gEmail: 'mila.corpuz@example.com' },
    { email: 'trisha.lim@bcp.edu.ph', firstName: 'Trisha Mae', lastName: 'Lim', studentNo: '2026-0016', qr: 'BCP-QR-2026-0016', prog: bsba._id, dept: cbaDept._id, yl: yearLevels[0]._id, sec: sections[5]._id, guardian: 'Henry Lim', gEmail: 'henry.lim@example.com' },
    { email: 'noah.santiago@bcp.edu.ph', firstName: 'Noah Vincent', lastName: 'Santiago', studentNo: '2026-0017', qr: 'BCP-QR-2026-0017', prog: bsed._id, dept: coeDept._id, yl: yearLevels[0]._id, sec: sections[7]._id, guardian: 'grace.santiago@example.com', gEmail: 'grace.santiago@example.com' },
    { email: 'camille.roxas@bcp.edu.ph', firstName: 'Camille Therese', lastName: 'Roxas', studentNo: '2026-0018', qr: 'BCP-QR-2026-0018', prog: bsed._id, dept: coeDept._id, yl: yearLevels[0]._id, sec: sections[7]._id, guardian: 'Victor Roxas', gEmail: 'victor.roxas@example.com' },
  ];

  const students = [];
  for (const st of studentDefs) {
    const u = await upsertUser({
      email: st.email,
      firstName: st.firstName,
      lastName: st.lastName,
      role: ROLES.STUDENT,
      institutionId: String(bcp._id),
    });
    const student = await Student.findOneAndUpdate(
      { institutionId: bcp._id, studentNumber: st.studentNo },
      {
        $set: {
          userId: u._id,
          qrCodeToken: st.qr,
          programId: st.prog,
          departmentId: st.dept,
          yearLevelId: st.yl,
          sectionId: st.sec,
          guardianName: st.guardian,
          guardianEmail: st.gEmail,
          guardianPhone: '+63 917 555 0100',
          status: 'ENROLLED',
        },
      },
      { upsert: true, new: true }
    );
    students.push(student);

    const enrollment = await Enrollment.findOneAndUpdate(
      { institutionId: bcp._id, studentId: student._id, academicYearId: ay._id, semesterId: sem._id },
      { $set: { programId: st.prog, yearLevelId: st.yl, sectionId: st.sec, status: 'ACTIVE' } },
      { upsert: true, new: true }
    );

    const enrolledSubjects =
      String(st.sec) === String(sections[0]._id) || String(st.sec) === String(sections[1]._id)
        ? [subjects[0], subjects[1]]
        : String(st.sec) === String(sections[2]._id) || String(st.sec) === String(sections[3]._id)
          ? [subjects[4], subjects[1]]
          : String(st.sec) === String(sections[6]._id)
            ? [subjects[5]]
            : String(st.sec) === String(sections[4]._id)
              ? [subjects[2]]
              : String(st.sec) === String(sections[5]._id)
                ? [subjects[3]]
                : [subjects[6]];

    for (const sub of enrolledSubjects) {
      await SubjectEnrollment.findOneAndUpdate(
        { institutionId: bcp._id, studentId: student._id, subjectId: sub._id, academicYearId: ay._id, semesterId: sem._id },
        { $set: { enrollmentId: enrollment._id, sectionId: st.sec, status: 'ENROLLED' } },
        { upsert: true, new: true }
      );
    }

    const guardian = await Guardian.findOneAndUpdate(
      { institutionId: bcp._id, email: st.gEmail },
      { $set: { fullName: st.guardian, relationship: 'Parent', phone: '+63 917 555 0100', preferredChannel: 'EMAIL' } },
      { upsert: true, new: true }
    );
    await StudentGuardian.findOneAndUpdate(
      { studentId: student._id, guardianId: guardian._id },
      { $set: { institutionId: bcp._id, isPrimary: true } },
      { upsert: true, new: true }
    );
  }

  // 15. Teaching Assignments & Class Schedules
  const scheduleDefs = [
    { subject: subjects[0], section: sections[0], teacher: teachers[0], room: rooms[0], day: 'MONDAY' as const, start: '08:00', end: '10:00' },
    { subject: subjects[1], section: sections[0], teacher: teachers[0], room: rooms[1], day: 'WEDNESDAY' as const, start: '10:30', end: '12:30' },
    { subject: subjects[2], section: sections[4], teacher: teachers[1], room: rooms[1], day: 'TUESDAY' as const, start: '13:00', end: '15:00' },
    { subject: subjects[3], section: sections[5], teacher: teachers[2], room: rooms[2], day: 'THURSDAY' as const, start: '09:00', end: '11:00' },
    { subject: subjects[4], section: sections[3], teacher: teachers[3], room: rooms[3], day: 'FRIDAY' as const, start: '13:00', end: '15:00' },
    { subject: subjects[5], section: sections[6], teacher: teachers[0], room: rooms[3], day: 'SATURDAY' as const, start: '08:00', end: '11:00' },
    { subject: subjects[6], section: sections[7], teacher: teachers[4], room: rooms[4], day: 'MONDAY' as const, start: '14:00', end: '16:00' },
  ];

  const schedules = [];
  for (const sc of scheduleDefs) {
    await TeachingAssignment.findOneAndUpdate(
      {
        institutionId: bcp._id,
        teacherId: sc.teacher._id,
        subjectId: sc.subject._id,
        sectionId: sc.section._id,
        academicYearId: ay._id,
        semesterId: sem._id,
      },
      { $set: { isActive: true } },
      { upsert: true, new: true }
    );

    const existingSched = await ClassSchedule.findOne({
      institutionId: bcp._id,
      subjectId: sc.subject._id,
      sectionId: sc.section._id,
      dayOfWeek: sc.day,
      startTime: sc.start,
    });
    if (existingSched) {
      schedules.push(existingSched);
    } else {
      schedules.push(
        await ClassSchedule.create({
          institutionId: bcp._id,
          academicYearId: ay._id,
          semesterId: sem._id,
          subjectId: sc.subject._id,
          sectionId: sc.section._id,
          teacherId: sc.teacher._id,
          roomId: sc.room._id,
          dayOfWeek: sc.day,
          startTime: sc.start,
          endTime: sc.end,
          isActive: true,
        })
      );
    }
  }

  // 16. Today's Open Session (BSIT-1A IT-101) + Historical 5-Day Sessions & Records for Rich Charts
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const startDt = new Date(now.getTime() - 20 * 60000);
  const endDt = new Date(now.getTime() + 100 * 60000);

  let session1 = await AttendanceSession.findOne({
    institutionId: bcp._id,
    subjectId: subjects[0]._id,
    sectionId: sections[0]._id,
    date: todayStr,
  });

  if (!session1) {
    session1 = await AttendanceSession.create({
      institutionId: bcp._id,
      academicYearId: ay._id,
      semesterId: sem._id,
      subjectId: subjects[0]._id,
      sectionId: sections[0]._id,
      teacherId: teachers[0]._id,
      classScheduleId: schedules[0]._id,
      roomId: rooms[0]._id,
      date: todayStr,
      startTime: startDt,
      endTime: endDt,
      timeInOpensAt: new Date(startDt.getTime() - 15 * 60000),
      lateAfter: new Date(startDt.getTime() + 15 * 60000),
      absenceCutoffAt: new Date(startDt.getTime() + 45 * 60000),
      status: 'OPEN',
      createdBy: adminUser._id,
    });
  }

  const existingRecCount = await AttendanceRecord.countDocuments({ attendanceSessionId: session1._id });
  if (existingRecCount === 0) {
    await AttendanceRecord.create([
      {
        institutionId: bcp._id,
        attendanceSessionId: session1._id,
        studentId: students[0]._id,
        subjectId: subjects[0]._id,
        sectionId: sections[0]._id,
        teacherId: teachers[0]._id,
        academicYearId: ay._id,
        semesterId: sem._id,
        date: todayStr,
        timeIn: new Date(startDt.getTime() + 2 * 60000),
        status: 'PRESENT',
        effectiveStatus: 'PRESENT',
        method: 'QR_SCAN',
        recordedBy: adminUser._id,
      },
      {
        institutionId: bcp._id,
        attendanceSessionId: session1._id,
        studentId: students[1]._id,
        subjectId: subjects[0]._id,
        sectionId: sections[0]._id,
        teacherId: teachers[0]._id,
        academicYearId: ay._id,
        semesterId: sem._id,
        date: todayStr,
        timeIn: new Date(startDt.getTime() + 18 * 60000),
        status: 'LATE',
        effectiveStatus: 'LATE',
        method: 'QR_SCAN',
        recordedBy: adminUser._id,
      },
    ]);
  }

  // Historical sessions over the past 5 days for charts, student history, and calendar
  const statusesPattern: Array<'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED'> = ['PRESENT', 'PRESENT', 'LATE', 'PRESENT', 'ABSENT'];
  for (let daysAgo = 1; daysAgo <= 5; daysAgo++) {
    const pastDate = new Date(now.getTime() - daysAgo * 86400000);
    const dateStr = pastDate.toISOString().slice(0, 10);
    const pStart = new Date(pastDate.setHours(8, 0, 0, 0));
    const pEnd = new Date(pastDate.setHours(10, 0, 0, 0));

    let histSession = await AttendanceSession.findOne({
      institutionId: bcp._id,
      subjectId: subjects[0]._id,
      sectionId: sections[0]._id,
      date: dateStr,
    });

    if (!histSession) {
      histSession = await AttendanceSession.create({
        institutionId: bcp._id,
        academicYearId: ay._id,
        semesterId: sem._id,
        subjectId: subjects[0]._id,
        sectionId: sections[0]._id,
        teacherId: teachers[0]._id,
        classScheduleId: schedules[0]._id,
        roomId: rooms[0]._id,
        date: dateStr,
        startTime: pStart,
        endTime: pEnd,
        timeInOpensAt: new Date(pStart.getTime() - 10 * 60000),
        lateAfter: new Date(pStart.getTime() + 15 * 60000),
        absenceCutoffAt: new Date(pStart.getTime() + 45 * 60000),
        status: 'CLOSED',
        absenceProcessed: true,
        createdBy: adminUser._id,
      });

      const bsit1aStudents = [students[0], students[1], students[2]];
      for (let idx = 0; idx < bsit1aStudents.length; idx++) {
        const stStatus = statusesPattern[(daysAgo + idx) % statusesPattern.length];
        await AttendanceRecord.create({
          institutionId: bcp._id,
          attendanceSessionId: histSession._id,
          studentId: bsit1aStudents[idx]._id,
          subjectId: subjects[0]._id,
          sectionId: sections[0]._id,
          teacherId: teachers[0]._id,
          academicYearId: ay._id,
          semesterId: sem._id,
          date: dateStr,
          timeIn: stStatus === 'ABSENT' ? null : new Date(pStart.getTime() + (stStatus === 'LATE' ? 20 : 3) * 60000),
          timeOut: stStatus === 'ABSENT' ? null : pEnd,
          status: stStatus,
          effectiveStatus: stStatus,
          method: stStatus === 'ABSENT' ? 'SYSTEM_AUTO' : 'QR_SCAN',
          recordedBy: adminUser._id,
        });
      }
    }
  }

  // Teacher attendance records
  for (let i = 0; i < teachers.length; i++) {
    await TeacherAttendanceRecord.findOneAndUpdate(
      { institutionId: bcp._id, teacherId: teachers[i]._id, date: todayStr },
      {
        $setOnInsert: {
          attendanceSessionId: session1._id,
          timeIn: startDt,
          status: i === 2 ? 'LATE' : 'PRESENT',
          remarks: i === 2 ? 'Traffic along Quirino Highway' : 'On time',
          recordedBy: adminUser._id,
        },
      },
      { upsert: true }
    );
  }

  // 17. Devices
  await AttendanceDevice.findOneAndUpdate(
    { institutionId: bcp._id, deviceCode: 'QR-GATE-01' },
    { $set: { name: 'Main Gate Browser QR Scanner', type: 'QR_BROWSER', location: 'Novaliches Main Campus Gate', status: 'CONNECTED', lastHeartbeatAt: new Date() } },
    { upsert: true }
  );

  await AttendanceDevice.findOneAndUpdate(
    { institutionId: bcp._id, deviceCode: 'RFID-LOBBY-01' },
    { $set: { name: 'IT Building RFID Reader (Standby)', type: 'RFID_USB', location: 'IT Building 1st Floor', status: 'DISCONNECTED' } },
    { upsert: true }
  );

  // 18. Award Types
  await AwardType.findOneAndUpdate(
    { institutionId: bcp._id, code: 'PERFECT_MONTHLY' },
    { $set: { name: 'Monthly Perfect Attendance Award', description: '100% attendance with zero tardiness for the month', period: 'MONTHLY', minAttendanceRate: 100, allowLate: false, allowExcused: false } },
    { upsert: true }
  );

  await AwardType.findOneAndUpdate(
    { institutionId: bcp._id, code: 'PERFECT_SEMESTER' },
    { $set: { name: 'Dean’s Perfect Attendance Citation', description: '98%+ attendance across the semester', period: 'SEMESTER', minAttendanceRate: 98, allowLate: false, allowExcused: true } },
    { upsert: true }
  );

  // 19. Excuse Slips & Notifications
  const existingExcuse = await ExcuseSlip.findOne({ institutionId: bcp._id, studentId: students[2]._id });
  if (!existingExcuse) {
    await ExcuseSlip.create([
      {
        institutionId: bcp._id,
        studentId: students[2]._id,
        subjectId: subjects[0]._id,
        attendanceSessionId: session1._id,
        date: todayStr,
        reason: 'Medical Appointment',
        description: 'Had a scheduled dental check-up with medical certificate.',
        status: 'PENDING',
      },
      {
        institutionId: bcp._id,
        studentId: students[0]._id,
        subjectId: subjects[1]._id,
        date: new Date(now.getTime() - 2 * 86400000).toISOString().slice(0, 10),
        reason: 'Family Emergency',
        description: 'Accompanied parent to hospital checkup.',
        status: 'APPROVED',
        reviewedBy: adminUser._id,
        reviewedAt: new Date(),
        reviewRemarks: 'Approved with parent letter',
      },
    ]);
  }

  const existingNotif = await Notification.findOne({ recipientUserId: adminUser._id });
  if (!existingNotif) {
    await Notification.create({
      institutionId: bcp._id,
      recipientUserId: adminUser._id,
      category: 'EXCUSE_UPDATE',
      title: 'New Excuse Slip Submitted',
      message: 'Kevin Joshua Ramos submitted an excuse slip for IT-101.',
    });
  }

  const existingAudit = await AuditLog.findOne({ institutionId: bcp._id, action: 'SYSTEM_SEED' });
  if (!existingAudit) {
    await AuditLog.create({
      institutionId: bcp._id,
      action: 'SYSTEM_SEED',
      module: 'SYSTEM',
      userEmail: 'system@attendify.edu.ph',
      role: 'SYSTEM',
      newValues: { institution: 'Bestlink College of the Philippines', studentCount: students.length },
    });
  }

  return {
    institutionId: String(bcp._id),
    secondInstitutionId: String(secondInst._id),
    counts: {
      institutions: await Institution.countDocuments({ isDeleted: false }),
      departments: await Department.countDocuments({ institutionId: bcp._id }),
      programs: await Program.countDocuments({ institutionId: bcp._id }),
      sections: await Section.countDocuments({ institutionId: bcp._id }),
      subjects: await Subject.countDocuments({ institutionId: bcp._id }),
      teachers: teachers.length,
      students: students.length,
      sessions: await AttendanceSession.countDocuments({ institutionId: bcp._id }),
      attendanceRecords: await AttendanceRecord.countDocuments({ institutionId: bcp._id }),
    },
    demoAccounts: [
      { role: 'SUPER_ADMIN', email: 'superadmin@attendify.edu.ph', password: env.seedDefaultPassword },
      { role: 'SCHOOL_ADMIN', email: 'schooladmin@bcp.edu.ph', password: env.seedDefaultPassword },
      { role: 'ADMIN', email: 'admin@bcp.edu.ph', password: env.seedDefaultPassword },
      { role: 'TEACHER', email: 'teacher@bcp.edu.ph', password: env.seedDefaultPassword },
      { role: 'STUDENT', email: 'student@bcp.edu.ph', password: env.seedDefaultPassword },
    ],
  };
}

if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  connectDatabase()
    .then(async () => {
      const result = await seedDatabase();
      console.log('Seed completed successfully:', JSON.stringify(result, null, 2));
      await disconnectDatabase();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await disconnectDatabase();
      process.exit(1);
    });
}
