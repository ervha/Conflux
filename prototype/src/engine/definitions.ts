// lib/core/constants/cube_constants.dart の判定ロジックの移植。
import { CONNECT_LABELS, CONNECT_SHORT_LABELS, ConnectType, CubeType } from './constants.generated.ts';

export { CONNECT_LABELS, ConnectType, CubeCategory, CubeType } from './constants.generated.ts';

export const ALL_CUBE_TYPES: readonly string[] = Object.values(CubeType);

export function getMaxSendLimit(cube: string): number {
  if (cube === CubeType.random) return 5;
  if (cube === CubeType.buttonOrSwitch) return 2;
  return 1;
}

export function isArea(cube: string): boolean {
  return cube === CubeType.touchArea || cube === CubeType.actionArea;
}

export function isSendType(type: string): boolean {
  return type === ConnectType.send || type.startsWith('send_');
}

export function isEnableAction(type: string, label = ''): boolean {
  if (type === ConnectType.enable || type === ConnectType.toggleEnable) return true;
  return (
    label.includes('有効化') ||
    label.includes('送受信を有効') ||
    label.includes('有効/無効切替') ||
    label.includes('送受信の切り替え')
  );
}

export function getLabel(type: string): string {
  return CONNECT_LABELS[type] ?? type;
}

export function getShortLabel(type: string): string {
  return CONNECT_SHORT_LABELS[type] ?? (isSendType(type) ? '送信' : '受信');
}

export function getSendOptions(cube: string): string[] {
  switch (cube) {
    case CubeType.buttonOrSwitch:
      return [ConnectType.sendOn, ConnectType.sendOff];
    case CubeType.timerA:
    case CubeType.timerB:
      return [ConnectType.sendTimerExpire];
    case CubeType.textEffect:
    case CubeType.soundA:
    case CubeType.soundB:
      return [ConnectType.sendEffectEnd];
    case CubeType.logicAnd:
      return [ConnectType.sendLogicSatisfied];
    case CubeType.counter:
      return [ConnectType.sendCountReached];
    case CubeType.delay:
      return [ConnectType.sendDelayElapsed];
    case CubeType.random:
      return [ConnectType.sendRandom];
    case CubeType.decoyMessage:
    case CubeType.teleporter:
    case CubeType.floatingMine:
    case CubeType.touchArea:
    case CubeType.actionArea:
      return [ConnectType.sendActionInteract];
    default:
      return [ConnectType.send];
  }
}

export function getReceiveOptions(cube: string): string[] {
  const list: string[] =
    cube === CubeType.logicAnd ? [ConnectType.receiveCond1, ConnectType.receiveCond2] : [ConnectType.receive];

  list.push(ConnectType.enable, ConnectType.disable, ConnectType.show, ConnectType.hide);

  if (cube !== CubeType.decoyMessage && cube !== CubeType.teleporter && cube !== CubeType.actionArea) {
    list.push(ConnectType.enableTouchable, ConnectType.disableTouchable);
  }
  if (
    cube === CubeType.buttonOrSwitch ||
    cube === CubeType.commonOther ||
    cube === CubeType.decoyMessage ||
    cube === CubeType.teleporter
  ) {
    list.push(ConnectType.enableAccessible, ConnectType.disableAccessible);
  }
  if (cube === CubeType.buttonOrSwitch) {
    list.push(ConnectType.turnOn, ConnectType.turnOff);
  }

  if (cube === CubeType.timerA || cube === CubeType.timerB) {
    list.push(
      ConnectType.timerStart,
      ConnectType.timerStop,
      ConnectType.timerAdd,
      ConnectType.timerSub,
      ConnectType.timerReset,
    );
  } else if (cube === CubeType.textEffect) {
    list.push(ConnectType.playTextEffect);
  } else if (cube === CubeType.soundA || cube === CubeType.soundB) {
    list.push(ConnectType.playSoundEffect);
  } else if (cube === CubeType.logicAnd) {
    list.push(ConnectType.resetReceived);
  } else if (cube === CubeType.counter) {
    list.push(ConnectType.incrementCount, ConnectType.resetCount);
  } else if (cube === CubeType.decoyMessage) {
    list.push(ConnectType.showMessage);
  }

  return list;
}
