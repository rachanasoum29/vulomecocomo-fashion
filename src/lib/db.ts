import sql from "mssql";

const config: sql.config = {
  server: process.env.DB_SERVER ?? "",
  port: Number(process.env.DB_PORT ?? 1433),
  database: process.env.DB_DATABASE ?? "",
  user: process.env.DB_USER ?? "",
  password: process.env.DB_PASSWORD ?? "",
  requestTimeout: 60_000,
  options: { encrypt: false, trustServerCertificate: true },
};

type DatabaseGlobal = typeof globalThis & { wf10Pool?: Promise<sql.ConnectionPool> };
const globalForDatabase = globalThis as DatabaseGlobal;
const columns = ["cutno", "style", "color", "total_balance", "total_balance_amt", "img"] as const;
const quote = (value: string) => "[" + value.split("]").join("]]" ) + "]";

export function getPool(): Promise<sql.ConnectionPool> {
  if (!config.server || !config.database || !config.user || !config.password) {
    throw new Error("Database configuration is incomplete.");
  }
  globalForDatabase.wf10Pool ??= new sql.ConnectionPool(config).connect();
  return globalForDatabase.wf10Pool;
}

export async function fetchStockRows(limit?: number): Promise<Record<string, unknown>[]> {
  const pool = await getPool();
  const names = columns.map((column) => `'${column}'`).join(", ");
  const metadata = await pool.request().query<{ TABLE_SCHEMA: string; TABLE_NAME: string; COLUMN_NAME: string }>(`
    SELECT s.name AS TABLE_SCHEMA, t.name AS TABLE_NAME, c.name AS COLUMN_NAME
    FROM sys.tables AS t
    INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
    INNER JOIN sys.columns AS c ON c.object_id = t.object_id
    WHERE c.name IN (${names})
  `);
  const tables = new Map<string, { schema: string; table: string; actualColumns: Map<string, string> }>();
  for (const row of metadata.recordset) {
    const key = `${row.TABLE_SCHEMA}\u0000${row.TABLE_NAME}`;
    let candidate = tables.get(key);
    if (!candidate) {
      candidate = { schema: row.TABLE_SCHEMA, table: row.TABLE_NAME, actualColumns: new Map() };
      tables.set(key, candidate);
    }
    candidate.actualColumns.set(row.COLUMN_NAME.toLowerCase(), row.COLUMN_NAME);
  }
  const candidates = [...tables.values()].filter((candidate) => columns.every((column) => candidate.actualColumns.has(column)));
  if (candidates.length !== 1) {
    throw new Error(candidates.length === 0
      ? "No SQL table contains all required product columns."
      : "Multiple SQL tables contain all required product columns; table selection is ambiguous.");
  }

  const { schema, table, actualColumns } = candidates[0];
  const selected = columns.map((column) => {
    const actual = actualColumns.get(column);
    if (!actual) throw new Error("The product table changed during discovery.");
    return quote(actual);
  });
  const top = limit === undefined ? "" : `TOP (${Math.max(0, Math.floor(limit))}) `;
  const result = await pool.request().query<Record<string, unknown>>(
    `SELECT ${top}${selected.join(", ")} FROM ${quote(schema)}.${quote(table)}`,
  );
  return result.recordset;
}
