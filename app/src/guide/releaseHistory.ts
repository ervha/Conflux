import { z } from 'zod';

export const releaseHistory = z.array(z.object({
  version: z.string().min(1),
  date: z.iso.date(),
  summary: z.array(z.string().min(1)).nonempty(),
}));

export type ReleaseEntry = z.infer<typeof releaseHistory>[number];
