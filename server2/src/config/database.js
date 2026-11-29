const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

// PostgreSQL connection pool (supports DATABASE_URL for cloud deployments)
const pool = new Pool(
  process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 5000,
      }
    : {
        host:     process.env.DB_HOST     || 'localhost',
        port:     parseInt(process.env.DB_PORT) || 5432,
        database: process.env.DB_NAME     || 'studysync',
        user:     process.env.DB_USER     || require('os').userInfo().username,
        password: process.env.DB_PASSWORD || undefined,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2000,
      }
);

// Auto-run schema migrations on connect if tables don't exist yet
async function initSchema() {
  try {
    const client = await pool.connect();
    console.log('[DB] PostgreSQL connected successfully');
    try {
      const res = await client.query("SELECT to_regclass('public.users') as tbl");
      if (!res.rows[0].tbl) {
        console.log('[DB] First run detected: Initializing database schema from schema.sql...');
        const schemaPath = path.resolve(__dirname, '../../../database/schema.sql');
        const altPath    = path.resolve(__dirname, '../../database/schema.sql');
        const fileToUse  = fs.existsSync(schemaPath) ? schemaPath : (fs.existsSync(altPath) ? altPath : null);
        if (fileToUse) {
          const sql = fs.readFileSync(fileToUse, 'utf-8');
          await client.query(sql);
          console.log('[DB] Schema initialized successfully!');
        }
      }
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[DB] Connection error:', err.message);
  }
}

initSchema();

module.exports = pool;
