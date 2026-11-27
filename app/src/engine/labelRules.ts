// コネクト行のメモ（label）の文言で動作を変える規則。現行の Dart 版どおり。
//
// 現行の validation・SimulationController は、メモに「有効化」「リセット」などが含まれると、
// 種別とは別に有効化・リセットとして扱う。新しいデータでは label は利用者のメモなので、
// この規則を残すかは未決定（PR 説明の未決定事項を参照）。突き合わせが通る間は現行どおりにする。
import { type ConnectTypeId, isEnableType } from '@/domain';

/** 無効状態でも受け付ける受信か（現行の isEnableAction）。 */
export function isEnableAction(type: ConnectTypeId, label: string): boolean {
  if (isEnableType(type)) return true;
  return (
    label.includes('有効化') ||
    label.includes('送受信を有効') ||
    label.includes('有効/無効切替') ||
    label.includes('送受信の切り替え')
  );
}

/** メモの文言でリセットとして扱うか（現行の isLabelReset）。 */
export function isLabelReset(label: string): boolean {
  return label.includes('リセット') || label.toLowerCase().includes('reset');
}
