// エンジンのテスト用の部品（試作A の test/helpers.ts を、新しい定義に合わせて移したもの）。
import { ConnectType, CubeType, type ConnectTypeId, createPart, type CubeTypeId, type Part } from '@/domain';
import * as engine from '@/engine';

export interface RowInit {
  readonly id: string;
  readonly type: ConnectTypeId;
  readonly channel: number;
  readonly label: string;
}

export const conn = (id: string, type: ConnectTypeId, channel: number, label = ''): RowInit => ({
  id,
  type,
  channel,
  label,
});

const key = (i: number) => `k${String(i).padStart(6, '0')}`;

/** パーツを作る。並び順は Sim に渡した配列の位置で決まる。 */
export function part(
  id: string,
  rows: readonly RowInit[],
  extra: { cubeType?: CubeTypeId } & Record<string, unknown> = {},
): Part {
  const { cubeType = 'common_other', ...rest } = extra;
  return {
    ...createPart({ id, spaceId: 's', order: key(0), name: id, cubeType }),
    ...rest,
    connects: Object.fromEntries(
      rows.map((r, i) => [r.id, { type: r.type, channel: r.channel, label: r.label, order: key(i) }]),
    ),
  } as Part;
}

/** recv チャンネルを受けて、すぐ send チャンネルへ流す中継パーツ */
export const relay = (id: string, recv: number, send: number): Part =>
  part(id, [conn(`${id}_r`, ConnectType.receiveRandom, recv), conn(`${id}_s`, ConnectType.sendRandom, send)], { cubeType: CubeType.random });

/** Dart の SimulationController と同じ呼び方ができる、テスト用の薄い入れ物。行は並び順の位置で指定する。 */
export class Sim {
  readonly circuit: engine.Circuit;
  state: engine.SimulationState;
  private readonly env: engine.Environment;

  constructor(parts: readonly Part[], env: Partial<engine.Environment> = {}) {
    this.env = { ...engine.defaultEnvironment, ...env };
    this.circuit = engine.compileCircuit(parts.map((p, i) => ({ ...p, order: key(i) })));
    this.state = engine.toggleSimulationMode(
      engine.syncWithParts(engine.emptyState(), this.circuit, this.env),
      this.circuit,
      this.env,
    );
  }

  private apply(result: engine.StepResult): engine.StepResult {
    this.state = result.state;
    return result;
  }

  private rowId(partId: string, index: number): string {
    return engine.rowsOf(this.circuit, partId)[index]?.id ?? '';
  }

  send(partId: string, rowIndex: number) {
    return this.apply(
      engine.triggerPartChannelSend(this.state, this.circuit, partId, this.rowId(partId, rowIndex), this.env),
    );
  }
  receive(partId: string, rowIndex: number) {
    return this.apply(
      engine.triggerPartChannelReceive(this.state, this.circuit, partId, this.rowId(partId, rowIndex), this.env),
    );
  }
  userTrigger(partId: string) {
    return this.apply(engine.userTriggerPart(this.state, this.circuit, partId, this.env));
  }
  tick(dtMs: number = engine.STEP_MS) {
    return this.apply(engine.tick(this.state, this.circuit, dtMs, this.env));
  }
  step() {
    return this.apply(engine.stepSignal(this.state, this.circuit, this.env));
  }
  seek(index: number) {
    this.state = engine.seekHistory(this.state, index);
  }

  node(id: string) {
    const node = this.state.nodes.get(id);
    if (!node) throw new Error(`unknown part: ${id}`);
    return node;
  }
  receivedCount(partId: string) {
    return this.state.logs.filter((e) => e.toPartId === partId).length;
  }
}
