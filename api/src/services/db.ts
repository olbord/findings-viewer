import type pg from 'pg';

/**
 * Anything that can run a query: a Pool, or a PoolClient inside a transaction.
 * Services depend on this instead of a concrete Pool so callers can compose
 * several service calls into one transaction.
 */
export type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;
