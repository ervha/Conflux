// キューブ種別ごとのアイコン・ミニマップ色・固有パラメータ表示の定義。
import {
  Bomb,
  Box,
  Clock,
  DoorOpen,
  GitMerge,
  Hash,
  Megaphone,
  MessageSquareText,
  Radio,
  Scan,
  Shuffle,
  Timer,
  TimerReset,
  ToggleRight,
  Volume2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  ACTION_TYPES,
  CubeType,
  MINE_DIRECTIONS,
  SOUND_EFFECTS_A,
  SOUND_EFFECTS_B,
  TEXT_EFFECTS,
  type CubeCategoryId,
  type CubeTypeId,
  type Part,
} from '@/domain';

export const CUBE_ICONS: Readonly<Record<CubeTypeId, LucideIcon>> = {
  [CubeType.footSwitch]: ToggleRight,
  [CubeType.footSwitchB]: ToggleRight,
  [CubeType.accessSwitch]: ToggleRight,
  [CubeType.commonOther]: Box,
  [CubeType.logicAnd]: GitMerge,
  [CubeType.counter]: Hash,
  [CubeType.delay]: Clock,
  [CubeType.random]: Shuffle,
  [CubeType.timerA]: Timer,
  [CubeType.timerB]: TimerReset,
  [CubeType.textEffect]: MessageSquareText,
  [CubeType.soundA]: Volume2,
  [CubeType.soundB]: Megaphone,
  [CubeType.arksDecoy]: Radio,
  [CubeType.messagePack]: Radio,
  [CubeType.teleporter]: DoorOpen,
  [CubeType.transferGate]: DoorOpen,
  [CubeType.floatingMine]: Bomb,
  [CubeType.touchArea]: Scan,
  [CubeType.actionArea]: Zap,
};

export interface ParamBadge {
  readonly text: string;
  readonly affectsSimulation: boolean;
}

/** 非シミュレーション項目や固有設定をノード上の簡潔なラベルとして返す。 */
export function formatCubeParamBadges(part: Part): ParamBadge[] {
  switch (part.cubeType) {
    case CubeType.textEffect:
      return [{ text: `演出: ${TEXT_EFFECTS[part.textEffect]}`, affectsSimulation: true }];
    case CubeType.soundA:
      return [{ text: `SE: ${SOUND_EFFECTS_A[part.soundEffect]}`, affectsSimulation: true }];
    case CubeType.soundB:
      return [{ text: `SE: ${SOUND_EFFECTS_B[part.soundEffect]}`, affectsSimulation: true }];
    case CubeType.transferGate:
    case CubeType.teleporter:
      return [{ text: `転移 #${part.teleportNum}`, affectsSimulation: true }];
    case CubeType.floatingMine:
      return [
        {
          text:
            part.mineDirection === 'none'
              ? `復帰 ${part.mineReturnTime}s`
              : `${MINE_DIRECTIONS[part.mineDirection]} ${part.mineDistance}m`,
          affectsSimulation: false,
        },
      ];
    case CubeType.actionArea:
      return part.actionType === 'none'
        ? []
        : [{ text: `条件: ${ACTION_TYPES[part.actionType]}`, affectsSimulation: false }];
    case CubeType.timerA:
      return [{ text: `送信まで ${part.timerSendSeconds}s`, affectsSimulation: true }];
    case CubeType.timerB:
      return [{ text: `初期値 ${part.timerInitialSeconds}s`, affectsSimulation: true }];
    default:
      return [];
  }
}

/** ミニマップ上のノード色（背景より少し濃いニュートラル基調＋分類別の控えめな差）。 */
export function categoryMinimapColor(category: CubeCategoryId, dark: boolean): string {
  if (dark) {
    switch (category) {
      case 'basic':
        return '#3b82f6';
      case 'logic':
        return '#8b5cf6';
      case 'timer_sound':
        return '#d97706';
      case 'gimmick':
        return '#0d9488';
      case 'area':
        return '#64748b';
    }
  }
  switch (category) {
    case 'basic':
      return '#2563eb';
    case 'logic':
      return '#7c3aed';
    case 'timer_sound':
      return '#b45309';
    case 'gimmick':
      return '#0f766e';
    case 'area':
      return '#475569';
  }
}
