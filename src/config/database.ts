import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { env } from './env.js';

let localMongoInstance: { stop: () => Promise<boolean> } | null = null;

export async function connectDatabase(uri?: string): Promise<typeof mongoose> {
  const targetUri = uri || env.mongodbUri;
  mongoose.set('strictQuery', true);

  try {
    return await mongoose.connect(targetUri, { serverSelectionTimeoutMS: 3000 });
  } catch (err) {
    // In local development, auto-boot persistent MongoDB if 127.0.0.1:27017 is not running
    const isLocalhost = targetUri.includes('127.0.0.1:27017') || targetUri.includes('localhost:27017');
    if (env.nodeEnv === 'development' && isLocalhost && !uri) {
      // @ts-ignore - dev-only dependency
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      const dbPath = path.resolve(process.cwd(), '.mongodb-data');
      if (!fs.existsSync(dbPath)) {
        fs.mkdirSync(dbPath, { recursive: true });
      }
      localMongoInstance = await MongoMemoryServer.create({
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
      return await mongoose.connect(targetUri);
    }
    throw err;
  }
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  if (localMongoInstance) {
    await localMongoInstance.stop();
    localMongoInstance = null;
  }
}
