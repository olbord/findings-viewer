import type { Queryable } from './db.js';

export function createHealthService(db: Queryable) {
  return {
    async isDatabaseUp(): Promise<boolean> {
      try {
        await db.query('SELECT 1');
        return true;
      } catch {
        return false;
      }
    },
  };
}

export type HealthService = ReturnType<typeof createHealthService>;
