import skill from '../../mcp-server/SKILL.md?raw';

export const hostedMcpUrl = 'https://mcp.conflux.reiun.com/mcp';
export const guideUri = 'conflux://spec/mcp-guide';

const prompt = {
  name: 'conflux-getting-started',
  title: 'Conflux MCP の使い方',
  description: '接続方法、回路の調査と編集、削除の承認手順を確認します。',
};

export const guideResource = { uri: guideUri, name: prompt.title, mimeType: 'text/markdown', text: skill };

export const mcpInstructions = [
  `Conflux は PSO2:NGS のクリエイティブスペースの回路を扱います。接続先は ${hostedMcpUrl}（Streamable HTTP）です。`,
  'クライアントでサーバーを登録し、利用者がブラウザで OAuth のログインと権限の許可を行います。',
  'tools/list で利用できるツールと入力を確認し、list_spaces で対象を選びます。編集前に conflux://spec/overview と関連仕様を読み、診断には diagnose_circuit、動作確認には simulate_circuit を使います。',
  '追加直後のパーツは同じ位置に重なります。追加・移動後は、追加が一区切りついた時点などに、自分の判断で auto_layout を使うか、重ならない座標を指定して盤面を見やすく保ちます。',
  '破壊的操作で confirmation_required が返ったら、利用者が confirmUrl で承認したあと、同じ操作を confirmationId 付きで再実行します。',
  `詳しい手順は ${guideUri} または ${prompt.name} プロンプトを参照してください。`,
].join('\n');

export const guidePrompts = { prompts: [prompt] };

export function getGuidePrompt(name: string) {
  if (name === prompt.name) {
    return {
      description: prompt.description,
      messages: [{ role: 'user', content: { type: 'text', text: skill } }],
    };
  }
}
