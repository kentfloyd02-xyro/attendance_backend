import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { registerAttendanceSocketEmitter } from './modules/attendance/attendanceEngine.service.js';
import { User } from './modules/users/user.model.js';
import { seedDatabase } from './database/seed.js';

async function bootstrap() {
  await connectDatabase();
  console.log('Connected to MongoDB');

  const existingUsers = await User.countDocuments();
  if (existingUsers === 0 || process.env.AUTO_SEED === 'true') {
    console.log('Empty database detected (or AUTO_SEED=true). Running auto-seed...');
    await seedDatabase();
    console.log('Auto-seed completed successfully');
  }

  const app = createApp();
  const server = http.createServer(app);

  const io = new SocketIOServer(server, {
    cors: {
      origin: env.clientUrl,
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    const institutionId = socket.handshake.query.institutionId as string | undefined;
    if (institutionId) {
      socket.join(`inst:${institutionId}`);
    }
  });

  registerAttendanceSocketEmitter((institutionId, event, payload) => {
    io.to(`inst:${institutionId}`).emit(event, payload);
  });

  server.listen(env.port, () => {
    console.log(`ATTENDIFY API Server listening on http://localhost:${env.port}`);
    console.log(`Swagger Docs available at http://localhost:${env.port}/api/docs`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start ATTENDIFY server:', err);
  process.exit(1);
});
