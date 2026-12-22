import { neon } from '@neondatabase/serverless';

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export const env = (): Record<string, string | undefined> => ({ ...import.meta.env, ...process.env });

export function getDb(url = env().DATABASE_URL): Db | null {
  if (!url) return null;
  const sql = neon(url);
  return { query: async <T>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[] };
}
