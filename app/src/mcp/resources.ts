import { guideResource } from './guide';
import {
  CHANNEL_RANGE, CHOICE_PARAMS, CONNECT_TYPES, CUBE_TYPE_IDS, CUBE_TYPES, NUMBER_PARAMS, defaultCubeParams, getReceiveOptions,
  getSendOptions, isCubeTypeId, isMessageCube, isSwitchCube, type CubeTypeId,
} from '@/domain';
import { WIRELESS_RECEIVER_THRESHOLD } from '@/layout/wiring';
import { DIAGNOSTIC_RULES, DROPPED_RULES } from '@/analysis/diagnostics';

const origin = 'conflux://spec/';
const reviewSource = 'docs/mcp-ngs-spec-consideration.md §3.4';
const confirmationStatuses = ['ゲームで確認済み', '資料ベース', '実装のみ', '未確認'] as const;
type Confirmation = (typeof confirmationStatuses)[number];

function evidence(source: string, status: Confirmation = '実装のみ') {
  return { status, source, evidence: null };
}

const discrepancies = [
  ['timer-a', 'タイマーキューブの初期値・進行・リセット', 'app/src/engine/time.ts',
    '0 秒から加算し、設定した送信秒数に達すると満了します。リセットで初期値に戻ります。'],
  ['self-loop', '自己送信の到達範囲', 'app/src/engine/propagation.ts',
    '送信元自身は受信先から除外します。'],
  ['timer-adjust', 'タイマー加減算と送信秒数', 'app/src/engine/time.ts',
    '加算と減算にはそれぞれの設定秒数を使います。増加型では送信秒数を上限とします。'],
  ['unused-params', 'シミュレーションで未使用の固有パラメータ', 'app/src/domain/cubeParams.ts',
    'マインの移動方向・復帰時間・移動距離、送信条件のアクションは保存されます。シミュレーションでの動作には使いません。'],
  ['interaction', '直接操作の経路と接触・アクセス設定の関係', 'app/src/engine/engine.ts',
    '直接操作はパーツに割り当てられた接触、アクセスまたはアクションの経路で判定します。送受信は isConnectEnabled で判定します。'],
  ['max-receive', '受信行上限の適用', 'app/src/domain/cubeTypes.ts',
    '受信項目数はパーツ種別ごとの設定可能な受信種別から導出します。入力検証では各種別への適合と重複を確認します。'],
  ['decoy-touchable', 'アークスデコイとメッセージパックの接触設定', 'app/src/domain/cubeTypes.ts',
    'アークスデコイは接触設定に対応します。メッセージパックは接触設定を持ちません。'],
  ['diagnostics', '診断規則が実機で検出する問題', 'app/src/analysis/diagnostics.ts',
    '回路診断は実機で確認された仕様を踏まえた静的な検査です。現在の規則一覧は conflux://spec/diagnostics にあります。'],
].map(([id, name, source, implementation]) => ({
  id, name, implementation, ...evidence(source ?? reviewSource, '未確認'), resolution: '未決定', reviewSource,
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
      partStates: {
        isVisible: '盤面での表示。接触・アクセス・送受信はそれぞれの状態で判定します。',
        isTouchable: '物理接触。接触経由の直接操作に使います。',
        isAccessible: 'アクセス。アクセス経由の直接操作に使います。',
        isConnectEnabled: 'コネクト送受信。OFF の間は送信を止め、「動作: 有効化」だけを受信できます。直接操作の可否は操作経路に対応する状態で判定します。',
      },
      userTriggerKind: {
        touch: '接触経由の直接操作。isTouchable が true のとき操作できます。',
        access: 'アクセス経由の直接操作。isAccessible が true のとき操作できます。',
        action: 'アクション経由の直接操作。接触・アクセスの状態に関係なく操作できます。',
        omitted: '直接操作の経路が未割り当てです。シミュレーション中の盤面に操作ボタンは表示されません。simulate_circuit の userTriggerPart は接触・アクセスによる制限をかけません。',
      },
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
          id, maxSend: CUBE_TYPES[id].maxSend, maxReceive: getReceiveOptions(id).length, ...cubeEvidence(id),
        })),
        maxReceiveValidated: false,
        partFields: {
          isVisible: 'シミュレーション開始時の表示（boolean）',
          isTouchable: 'シミュレーション開始時の物理接触の有効・無効（boolean）',
          isAccessible: 'シミュレーション開始時のアクセスの有効・無効（boolean）',
          isConnectEnabled: 'シミュレーション開始時のコネクト送受信の有効・無効（boolean）。新規作成時の既定値は判定エリアで false、その他で true です。',
        },
        ...evidence(parameterSource),
      },
      firestore: {
        description: 'Firestore 上でのデータ保全上限。ゲーム側の確認状況は game を参照してください。',
        ...evidence('app/firestore.rules'),
      },
      game: gameConstraints(),
    }),
  },
  {
    key: 'discrepancies',
    name: '実機との比較と盤面表示の補足',
    read: () => [...discrepancies, {
      id: 'wireless-count',
      name: '盤面のワイヤレス表示',
      implementation: '受信行数がしきい値以上か、リセット受信行があるチャンネルをワイヤレス表示にします。',
      receiverRowThreshold: WIRELESS_RECEIVER_THRESHOLD,
      ...evidence('app/src/layout/wiring.ts'),
    }],
  },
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
const { uri: guideUri, name: guideName, mimeType: guideMimeType } = guideResource;
export const resourceList = [
  ...resources.map(({ key, name }) => ({ uri: origin + key, name, mimeType })),
  { uri: guideUri, name: guideName, mimeType: guideMimeType },
];
export const resourceTemplates = [{ uriTemplate: origin + 'cubes/{cubeTypeId}', name: 'キューブの仕様', mimeType }];

export function readResource(uri: string) {
  if (uri === guideUri) return guideResource;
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
