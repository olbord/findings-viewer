import type { Case, ListCasesQuery } from '../schemas/case.js';
import type { Queryable } from './db.js';
import { NotFoundError } from './errors.js';

const CASE_COLUMNS = `
  case_id    AS "caseId",
  case_code  AS "caseCode",
  title,
  status,
  created_at AS "createdAt"`;

export function createCaseService(db: Queryable) {
  return {
    async list({ status, limit, offset }: ListCasesQuery): Promise<Case[]> {
      const { rows } = await db.query<Case>(
        `SELECT ${CASE_COLUMNS}
           FROM investigation_case
          WHERE ($1::varchar IS NULL OR status = $1)
          ORDER BY created_at DESC, case_id DESC
          LIMIT $2 OFFSET $3`,
        [status ?? null, limit, offset],
      );
      return rows;
    },

    async getById(caseId: number): Promise<Case> {
      const { rows } = await db.query<Case>(
        `SELECT ${CASE_COLUMNS} FROM investigation_case WHERE case_id = $1`,
        [caseId],
      );
      const found = rows[0];
      if (!found) throw new NotFoundError(`Case ${caseId} not found`);
      return found;
    },
  };
}

export type CaseService = ReturnType<typeof createCaseService>;
