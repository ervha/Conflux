import {
  CHANNEL_RANGE, CHOICE_PARAMS, CONNECT_TYPES, CUBE_TYPE_IDS, CUBE_TYPES, NUMBER_PARAMS, defaultCubeParams, getReceiveOptions,
  getSendOptions, isCubeTypeId, isMessageCube, isSwitchCube, type CubeTypeId,
} from '@/domain';
import { DIAGNOSTIC_RULES, DROPPED_RULES } from '@/analysis/diagnostics';

const origin = 'conflux://spec/';
const reviewSource = 'docs/mcp-ngs-spec-consideration.md §3.4';
const confirmationStatuses = ['ゲームで確認済み', '資料ベース', '実装のみ', '未確認'] as const;
type Confirmation = (typeof confirmationStatuses)[number];

function evidence(source: string, status: Confirmation = '実装のみ') {
  return { status, source, evidence: null };
}

const discrepancies = [
  ['timer-a', 'タイマー A の初期値・進行・リセット', 'app/src/engine/time.ts'],
  ['self-loop', '自己送信の到達範囲', 'app/src/engine/propagation.ts'],
  ['wireless-count', 'ワイヤレス判定で数える受信行', 'prototype/REPORT-A.md §3.4'],
  ['timer-adjust', 'タイマー加減算と送信秒数', 'app/src/engine/time.ts'],
  ['unused-params', 'シミュレーションで未使用の固有パラメータ', 'app/src/domain/cubeParams.ts'],
  ['interaction', '接触・アクセス無効時の操作', 'app/src/engine/engine.ts'],
  ['max-receive', '受信行上限の適用', 'app/src/domain/cubeTypes.ts'],
  ['decoy-touchable', 'アークスデコイとメッセージパックの接触設定', 'app/src/domain/cubeTypes.ts'],
  ['diagnostics', '診断規則が実機で検出する問題', 'app/src/analysis/diagnostics.ts'],
].map(([id, name, source]) => ({
  id, name, ...evidence(source ?? reviewSource, '未確認'), resolution: '未決定', reviewSource,
}));

export function gameConstraints() {
  return {
    verified: [],
    unknown: discrepancies,
    source: reviewSource,
  };
}

const cubeSource = 'app/src/domain/cubeTypes.ts';
function cubeEvidence(id: CubeTypeId) {
  return evidence(cubeSource, isSwitchCube(id) || isMessageCube(id) ? '未確認' : '実装のみ');
}

const parameterSource = 'app/src/domain/cubeParams.ts';
const diagnosticsSource = 'app/src/analysis/diagnostics.ts';

const resources = [
  {
    key: 'overview',
    name: 'NGS クリエイティブスペースの仕様概要',
    read: () => ({
      confirmationStatuses,
      terminology: { cube: 'パーツの種別', connect: 'チャンネルを介した送信・受信の設定' },
      guidance: '実機で未確認の項目は推測で補わず、現行コードの定義はシミュレーターの挙動として扱います。',
      ...evidence('docs/mcp-ngs-spec-consideration.md §3', '未確認'),
    }),
  },
  {
    key: 'cubes',
    name: 'キューブ種別',
    read: () => CUBE_TYPE_IDS.map((id) => ({ id, ...CUBE_TYPES[id], ...cubeEvidence(id) })),
  },
  {
    key: 'connect-types',
    name: 'コネクト種別',
    read: () => Object.entries(CONNECT_TYPES).map(([id, def]) => ({
      id, ...def, ...evidence('app/src/domain/connectTypes.ts'),
    })),
  },
  {
    key: 'constraints',
    name: 'チャンネルとデータの制約',
    read: () => ({
      simulator: {
        channelRange: CHANNEL_RANGE,
        rows: CUBE_TYPE_IDS.map((id) => ({
          id, maxSend: CUBE_TYPES[id].maxSend, maxReceive: CUBE_TYPES[id].maxReceive, ...cubeEvidence(id),
        })),
        maxReceiveValidated: false,
        partFields: { isConnectEnabled: 'シミュレーション開始時のコネクト送受信の有効・無効（boolean）' },
        ...evidence(parameterSource),
      },
      firestore: {
        description: 'Firestore 上でのデータ保全上限。ゲーム側の確認状況は game を参照してください。',
        ...evidence('app/firestore.rules'),
      },
      game: gameConstraints(),
    }),
  },
  { key: 'discrepancies', name: '実機での確認が必要な項目', read: () => discrepancies },
  {
    key: 'diagnostics',
    name: '回路診断の規則',
    read: () => ({
      active: Object.values(DIAGNOSTIC_RULES).map((rule) => ({ ...rule, ...evidence(diagnosticsSource) })),
      dropped: DROPPED_RULES.map((rule) => ({ ...rule, ...evidence(diagnosticsSource) })),
    }),
  },
];

const mimeType = 'application/json';
export const resourceList = resources.map(({ key, name }) => ({ uri: origin + key, name, mimeType }));
export const resourceTemplates = [{ uriTemplate: origin + 'cubes/{cubeTypeId}', name: 'キューブの仕様', mimeType }];

export function readResource(uri: string) {
  const fixed = resources.find(({ key }) => origin + key === uri);
  if (fixed) return { uri, mimeType, text: JSON.stringify(fixed.read()) };
  if (!uri.startsWith(origin + 'cubes/')) return undefined;
  const id = uri.slice((origin + 'cubes/').length);
  if (!isCubeTypeId(id)) return undefined;
  const definition = CUBE_TYPES[id];
  const data = {
    id, ...definition, ...cubeEvidence(id),
    send: getSendOptions(id),
    receive: getReceiveOptions(id),
    parameters: Object.fromEntries(Object.entries({ ...NUMBER_PARAMS, ...CHOICE_PARAMS })
      .filter(([key]) => Object.hasOwn(defaultCubeParams(id), key))
      .map(([key, param]) => [key, { ...param, ...evidence(parameterSource) }])),
  };
  return { uri, mimeType, text: JSON.stringify(data) };
}
