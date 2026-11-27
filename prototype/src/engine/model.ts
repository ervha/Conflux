// lib/models/connect_item.dart と lib/models/part_item.dart の、試作に必要な部分の移植。
// JSON の読み書きと旧キーの読み替えは、この試作の対象外。
import { CubeType } from './constants.generated.ts';

export interface ConnectItem {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  /** 現行と同じく文字列。数値として使うときは channelOf を通す。 */
  readonly channelNumber: string;
}

export interface PartItem {
  readonly id: string;
  readonly partName: string;
  readonly cubeType: string;
  readonly tag: string;
  readonly description: string;
  readonly delaySeconds: number;
  readonly targetCount: number;
  readonly timerSeconds: number;
  readonly textEffect: string;
  readonly soundEffect: string;
  readonly isVisible: boolean;
  readonly isTouchable: boolean;
  readonly isAccessible: boolean;
  readonly initialDisabled: boolean;
  readonly x: number;
  readonly y: number;
  readonly connects: readonly ConnectItem[];
}

export function createConnect(init: { id: string; type: string; channel: number | string; label?: string }): ConnectItem {
  return { id: init.id, type: init.type, label: init.label ?? '', channelNumber: String(init.channel) };
}

/** 既定値は PartItem のコンストラクタに合わせる。 */
export function createPart(init: Partial<PartItem> & Pick<PartItem, 'id'>): PartItem {
  return {
    partName: init.id,
    cubeType: CubeType.commonOther,
    tag: '',
    description: '',
    delaySeconds: 1,
    targetCount: 2,
    timerSeconds: 10,
    textEffect: 'GOAL',
    soundEffect: '正解',
    isVisible: true,
    isTouchable: true,
    isAccessible: true,
    initialDisabled: false,
    x: 100,
    y: 100,
    connects: [],
    ...init,
  };
}

/** 数値化できない値は 1、範囲外は 1〜999 に丸める（Dart の channelInt と同じ。16進表記は扱わない）。 */
export function channelOf(connect: ConnectItem): number {
  if (!/^\s*[+-]?\d+\s*$/.test(connect.channelNumber)) return 1;
  const parsed = Number(connect.channelNumber);
  if (parsed < 1) return 1;
  if (parsed > 999) return 999;
  return parsed;
}

export function formatChannel(channel: number): string {
  return String(channel).padStart(3, '0');
}
