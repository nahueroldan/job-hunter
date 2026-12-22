import { neon } from '@neondatabase/serverless';

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

// Solo process.env: cualquier uso de import.meta.env deja secretos escritos en el bundle.
export const env = (): Record<string, string | undefined> => process.env;

export function getDb(url = env().DATABASE_URL): Db | null {
  if (!url) return null;
  const sql = neon(url);
  return { query: async <T>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[] };
}
