import type { SignalDelivery } from '@/engine';

const byQueue = new WeakMap<readonly SignalDelivery[], ReadonlyMap<string, readonly SignalDelivery[]>>();

export function deliveriesByWire(queue: readonly SignalDelivery[]): ReadonlyMap<string, readonly SignalDelivery[]> {
  const cached = byQueue.get(queue);
  if (cached) return cached;

  const wires = new Map<string, SignalDelivery[]>();
  for (const delivery of queue) {
    const wire = wires.get(delivery.wireId);
    if (wire) wire.push(delivery);
    else wires.set(delivery.wireId, [delivery]);
  }
  byQueue.set(queue, wires);
  return wires;
}
