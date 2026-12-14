import { z } from 'zod';

// Mirrors chk_investigation_case_status in db/schema.sql
export const caseStatusSchema = z.enum(['open', 'in_review', 'closed', 'archived']);
export type CaseStatus = z.infer<typeof caseStatusSchema>;

export const caseSchema = z.object({
  caseId: z.number().int(),
  caseCode: z.string(),
  title: z.string().nullable(),
  status: caseStatusSchema,
  createdAt: z.date(),
});
export type Case = z.infer<typeof caseSchema>;

export const caseIdParamsSchema = z.object({
  caseId: z.coerce.number().int().positive(),
});

export const listCasesQuerySchema = z.object({
  status: caseStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListCasesQuery = z.infer<typeof listCasesQuerySchema>;
