import { createConnect, createPart, type ConnectItem, type PartItem } from '../src/engine/model.ts';
import * as engine from '../src/engine/engine.ts';
import { ConnectType } from '../src/engine/definitions.ts';

export const conn = (id: string, type: string, channel: number, label = ''): ConnectItem =>
  createConnect({ id, type, channel, label });

export const part = (id: string, connects: ConnectItem[], extra: Partial<PartItem> = {}): PartItem =>
  createPart({ id, connects, ...extra });

/** recv チャンネルを受けて、すぐ send チャンネルへ流す中継パーツ */
export const relay = (id: string, recv: number, send: number): PartItem =>
  part(id, [conn(`${id}_r`, ConnectType.receive, recv), conn(`${id}_s`, ConnectType.send, send)]);

/** Dart の SimulationController と同じ呼び方ができる、テスト用の薄い入れ物 */
export class Sim {
  readonly circuit: engine.Circuit;
  state: engine.SimulationState;
  private readonly env: engine.Environment;

  constructor(parts: PartItem[], env: engine.Environment = engine.defaultEnvironment) {
    this.env = env;
    this.circuit = engine.compileCircuit(parts);
    this.state = engine.toggleSimulationMode(engine.syncWithParts(engine.emptyState(), this.circuit), this.circuit);
  }

  private apply(result: engine.StepResult): engine.StepResult {
    this.state = result.state;
    return result;
  }

  send(partId: string, connectIndex: number) {
    return this.apply(engine.triggerPartChannelSend(this.state, this.circuit, partId, connectIndex, this.env));
  }
  receive(partId: string, connectIndex: number) {
    return this.apply(engine.triggerPartChannelReceive(this.state, this.circuit, partId, connectIndex, this.env));
  }
  userTrigger(partId: string) {
    return this.apply(engine.userTriggerPart(this.state, this.circuit, partId, this.env));
  }
  tick(dt = 0.1) {
    return this.apply(engine.tick(this.state, this.circuit, dt, this.env));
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
