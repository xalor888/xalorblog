import mysql from 'mysql2/promise';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import { env } from '../env.js';
import * as schema from './schema.js';

let poolInstance: mysql.Pool | null = null;
let dbInstance: MySql2Database<typeof schema> | null = null;

export function getPool(): mysql.Pool {
  if (!poolInstance) {
    poolInstance = mysql.createPool({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
      database: env.db.database,
      waitForConnections: true,
      connectionLimit: 12,
      maxIdle: 6,
      idleTimeout: 60_000,
      timezone: 'local',
      dateStrings: ['DATE', 'DATETIME', 'TIMESTAMP'],
      charset: 'utf8mb4',
    });
  }
  return poolInstance;
}

export function getDb(): MySql2Database<typeof schema> {
  if (!dbInstance) {
    dbInstance = drizzle({ client: getPool(), schema, mode: 'default' }) as unknown as MySql2Database<typeof schema>;
  }
  return dbInstance;
}

export async function closeDb(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    dbInstance = null;
  }
}

export type AppDb = ReturnType<typeof getDb>;
export { schema };
