import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo]! + (sorted[Math.ceil(pos)]! - sorted[lo]!) * (pos - lo);
}

export const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

export function environment() {
  const version = (name: string) =>
    JSON.parse(readFileSync(new URL(`../node_modules/${name}/package.json`, import.meta.url), 'utf8')).version;
  return {
    date: new Date().toISOString(),
    baseCommit: execSync('git rev-parse --short HEAD').toString().trim(),
    cpu: os.cpus()[0]!.model,
    cores: os.cpus().length,
    memoryGB: round(os.totalmem() / 1024 ** 3),
    kernel: os.release(),
    node: process.version,
    firebase: version('firebase'),
    firebaseTools: version('firebase-tools'),
    loadAverage: os.loadavg().map((n) => round(n, 2)),
  };
}

export function save(name: string, data: unknown) {
  writeFileSync(new URL(`results/${name}.json`, import.meta.url), `${JSON.stringify(data, null, 1)}\n`);
}
