import { createCaseService } from './cases.js';
import type { Queryable } from './db.js';
import { createFindingService } from './findings.js';
import { createHealthService } from './health.js';
import { createLookupService } from './lookups.js';
import { createNoteTemplateService } from './notes.js';

/**
 * Shared service layer. Framework-agnostic: usable from HTTP routes,
 * scripts, background jobs, or tests. Pass a PoolClient to run every
 * service call inside the same transaction.
 */
export function createServices(db: Queryable) {
  return {
    cases: createCaseService(db),
    findings: createFindingService(db),
    health: createHealthService(db),
    lookups: createLookupService(db),
    noteTemplates: createNoteTemplateService(db),
  };
}

export type Services = ReturnType<typeof createServices>;

export type { Queryable } from './db.js';
export * from './errors.js';
