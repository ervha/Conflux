// Issue #98 と #155 で削除したコネクト種別。旧フィクスチャと保存データの検証に使う。
export const REMOVED_CONNECT_TYPES: readonly string[] = [
  'toggle_enable',
  'toggle_visible',
  'toggle_touchable',
  'toggle_accessible',
  'toggle_on_off',
  'timer_start_stop',
  'timer_add_sub',
  'send',
  'receive',
];
