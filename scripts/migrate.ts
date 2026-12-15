import { migrate, pool } from '../server/db.js'; await migrate(); await pool.end();
