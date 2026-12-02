import fs from 'fs';
import path from 'path';
import { MongoMemoryServer } from 'mongodb-memory-server';

async function startLocalMongo() {
  const dbPath = path.resolve(process.cwd(), '.mongodb-data');
  if (!fs.existsSync(dbPath)) {
    fs.mkdirSync(dbPath, { recursive: true });
  }

  const mongod = await MongoMemoryServer.create({
    instance: {
      port: 27017,
      ip: '127.0.0.1',
      dbPath,
      storageEngine: 'wiredTiger',
    },
    binary: {
      version: '4.4.29',
    },
  });

  console.log(`Local persistent MongoDB running at ${mongod.getUri()}`);
  console.log(`Data directory: ${dbPath}`);
  console.log('Keep this terminal open while running the backend and seed scripts.');

  const shutdown = async () => {
    await mongod.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startLocalMongo().catch((err) => {
  console.error('Failed to start local MongoDB:', err);
  process.exit(1);
});
