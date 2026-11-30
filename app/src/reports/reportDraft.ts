import { z } from 'zod';

export const REPORT_SUBJECT_LIMIT = 120;
export const REPORT_CONTENT_LIMIT = 4000;

export const reportDraftSchema = z.object({
  subject: z.string().trim().min(1).max(REPORT_SUBJECT_LIMIT),
  content: z.string().trim().min(1).max(REPORT_CONTENT_LIMIT),
});

export type SendReport = (draft: z.input<typeof reportDraftSchema>) => Promise<void>;
