import sql from "mssql";

const columns = ["cutno", "style", "color", "total_balance", "total_balance_amt", "img"];
const config = {
  server: process.env.DB_SERVER,
  port: Number(process.env.DB_PORT ?? 1433),
  database: process.env.DB_DATABASE,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  requestTimeout: 60_000,
  options: { encrypt: false, trustServerCertificate: true },
};
const quote = (value) => "[" + value.split("]").join("]]" ) + "]";

const pool = new sql.ConnectionPool(config);
try {
  await pool.connect();
  const names = columns.map((column) => `'${column}'`).join(", ");
  const metadata = await pool.request().query(`
    SELECT s.name AS TABLE_SCHEMA, t.name AS TABLE_NAME, c.name AS COLUMN_NAME
    FROM sys.tables AS t
    INNER JOIN sys.schemas AS s ON s.schema_id = t.schema_id
    INNER JOIN sys.columns AS c ON c.object_id = t.object_id
    WHERE c.name IN (${names})
  `);
  const tables = new Map();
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
  const result = await pool.request().query(`SELECT TOP (10) ${selected.join(", ")} FROM ${quote(schema)}.${quote(table)}`);
  console.log(result.recordset);
} finally {
  await pool.close();
}