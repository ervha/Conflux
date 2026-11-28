import { z } from 'zod';
import {
  CHANNEL_RANGE, CHOICE_PARAMS, NUMBER_PARAMS, idSchema, isEnableType, isSendType,
  sortConnectRows, type Part,
} from '@/domain';
import {
  compileCircuit, defaultEnvironment, emptyState, MAX_EVENTS_PER_PROPAGATION,
  stepSignal, syncWithParts, tick, toggleSimulationMode, triggerPartChannelReceive, triggerPartChannelSend,
  userTriggerPart, type StepResult,
} from '@/engine';
import { isEnableAction, isLabelReset } from '@/engine/labelRules';
import { ToolError } from './storage';

const maxTickMs = 60_000;
const maxTotalTickMs = 300_000;
export const maxSimulationParts = 300;
export const operationsSchema = z.array(z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('tick'), dtMs: z.int().min(0).max(maxTickMs) }),
  z.strictObject({ type: z.literal('stepSignal') }),
  z.strictObject({ type: z.literal('userTriggerPart'), partId: idSchema }),
  z.strictObject({ type: z.literal('triggerPartChannelSend'), partId: idSchema, rowId: idSchema }),
  z.strictObject({ type: z.literal('triggerPartChannelReceive'), partId: idSchema, rowId: idSchema }),
])).max(100);

function limitsExceeded(message: string): never {
  throw new ToolError({ code: 'simulation_limit', message });
}

export function simulate(parts: readonly Part[], operations: z.infer<typeof operationsSchema>, seed: number) {
  if (parts.length > maxSimulationParts) limitsExceeded('シミュレーションは300パーツまでです。');
  const totalTickMs = operations.reduce((sum, op) => sum + (op.type === 'tick' ? op.dtMs : 0), 0);
  if (totalTickMs > maxTotalTickMs) limitsExceeded('tick の合計は300,000 msまでです。');

  const circuit = compileCircuit(parts);
  if (circuit.partById.size !== parts.length) {
    throw new ToolError({ code: 'duplicate_part_id', message: 'パーツ ID が重複しています。' });
  }

  let randomState = seed;
  const environment = {
    ...defaultEnvironment,
    randomInt(bound: number) {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return Math.floor(randomState / 2 ** 32 * bound);
    },
  };

  let state = toggleSimulationMode(syncWithParts(emptyState(), circuit, environment), circuit, environment);
  let isTruncated = false;
  let eventCount = 0;
  const steps = [];
  for (const op of operations) {
    if ('partId' in op) {
      const part = circuit.partById.get(op.partId);
      if (!part) throw new ToolError({ code: 'part_not_found', message: '操作対象のパーツが見つかりません。' });
      if ('rowId' in op) {
        const row = Object.hasOwn(part.connects, op.rowId) ? part.connects[op.rowId] : undefined;
        if (!row || isSendType(row.type) !== (op.type === 'triggerPartChannelSend')) {
          throw new ToolError({ code: 'invalid_row', message: '指定方向のコネクト行が見つかりません。' });
        }
      }
    }
    let result: StepResult;
    switch (op.type) {
      case 'tick': result = tick(state, circuit, op.dtMs, environment); break;
      case 'stepSignal': result = stepSignal(state, circuit, environment); break;
      case 'userTriggerPart': result = userTriggerPart(state, circuit, op.partId, environment); break;
      case 'triggerPartChannelSend': result = triggerPartChannelSend(state, circuit, op.partId, op.rowId, environment); break;
      case 'triggerPartChannelReceive': result = triggerPartChannelReceive(state, circuit, op.partId, op.rowId, environment); break;
    }
    state = result.state;
    const remaining = MAX_EVENTS_PER_PROPAGATION - eventCount;
    const events = result.events.slice(0, remaining);
    eventCount += events.length;
    steps.push({ operation: op, events, activatedPartIds: [...result.activatedPartIds], messages: result.messages });
    isTruncated = result.isTruncated || events.length < result.events.length;
    if (isTruncated) break;
  }

  return {
    nodes: Object.fromEntries(state.nodes),
    steps,
    isTruncated,
    metadata: {
      seed,
      channelRange: CHANNEL_RANGE,
      unusedParameters: Object.entries({ ...NUMBER_PARAMS, ...CHOICE_PARAMS })
        .filter(([, definition]) => !definition.affectsSimulation).map(([key]) => key),
      labelRulesEnabled: true,
      labelRuleMatches: parts.flatMap((part) => sortConnectRows(part.connects)
        .filter((row) => !isSendType(row.type))
        .flatMap((row) => {
          const enable = !isEnableType(row.type) && isEnableAction(row.type, row.label);
          const reset = isLabelReset(row.label);
          return enable || reset ? [{ partId: part.id, rowId: row.id, enable, reset }] : [];
        })),
    },
  };
}
