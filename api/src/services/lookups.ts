import type { EntityType, ReliabilityType } from '../schemas/lookup.js';
import type { Queryable } from './db.js';

export function createLookupService(db: Queryable) {
  return {
    async listEntityTypes(): Promise<EntityType[]> {
      const { rows } = await db.query<EntityType>(
        `SELECT entity_type_id   AS "entityTypeId",
                entity_type_name AS "entityTypeName"
           FROM entity_type
          ORDER BY entity_type_id`,
      );
      return rows;
    },

    async listReliabilityTypes(): Promise<ReliabilityType[]> {
      const { rows } = await db.query<ReliabilityType>(
        `SELECT reliability_type_id AS "reliabilityTypeId",
                reliability_code    AS "reliabilityCode",
                reliability_name    AS "reliabilityName",
                sort_order          AS "sortOrder",
                description
           FROM reliability_type
          ORDER BY sort_order`,
      );
      return rows;
    },
  };
}

export type LookupService = ReturnType<typeof createLookupService>;
