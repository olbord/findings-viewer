import pg from 'pg';
import type { Config } from './config.js';

// int8 (bigint) columns come back as strings by default. Our ids fit well
// within Number.MAX_SAFE_INTEGER, so parse them as numbers.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export function createPool(config: Config): pg.Pool {
  return new pg.Pool({
    host: config.POSTGRES_HOST,
    port: config.POSTGRES_PORT,
    database: config.POSTGRES_DB,
    user: config.POSTGRES_USER,
    password: config.POSTGRES_PASSWORD,
  });
}
