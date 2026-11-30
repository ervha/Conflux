import { z } from 'zod';
import { channelSchema, savedPartShapeSchema, type Part } from '@/domain';

export const MAX_TEMPLATE_PARTS = 100;
export const MAX_TEMPLATE_BYTES = 256 * 1024;

// パーツの検証を共通化し、盤面でのみ必要な ID と順序キーを取り除く。
const templatePartSchema = z.looseObject({})
  .transform<unknown>((input) => ({ ...input, id: 'template', spaceId: 'template', order: 'template' }))
  .pipe(savedPartShapeSchema)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 盤面専用のフィールドを取り除くための分割代入。
  .transform(({ id, spaceId, order, ...part }) => part);

const memoChannelSchema = z.string().refine((key) =>
  String(Number(key)) === key && channelSchema.safeParse(Number(key)).success,
);

export const templateSchema = z.object({
  parts: z.array(templatePartSchema)
    .min(1, 'テンプレートにパーツがありません。')
    .max(MAX_TEMPLATE_PARTS, 'テンプレートに含められるパーツは最大100個です。'),
  memos: z.record(memoChannelSchema, z.string().min(1)),
}).superRefine((template, ctx) => {
  const channels = new Set(templateChannels(template.parts));
  for (const key of Object.keys(template.memos)) {
    if (!channels.has(Number(key))) {
      ctx.addIssue({
        code: 'custom', path: ['memos', key], message: 'テンプレート内で使われていないチャンネルです。',
      });
    }
  }
  if (new TextEncoder().encode(JSON.stringify(template)).byteLength > MAX_TEMPLATE_BYTES) {
    ctx.addIssue({ code: 'custom', message: 'テンプレートのサイズは256 KiBまでです。' });
  }
});

export type PartTemplate = z.infer<typeof templateSchema>;

export function templateChannels(parts: readonly Pick<Part, 'connects'>[]): number[] {
  const channels = new Set<number>();
  for (const part of parts) {
    for (const row of Object.values(part.connects)) channels.add(row.channel);
  }
  return [...channels];
}
