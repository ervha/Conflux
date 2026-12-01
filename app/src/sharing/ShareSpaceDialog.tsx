// スペース共有（招待リンク発行・一覧・失効、参加者管理、スペース改名・削除・退出）ダイアログ（P14・J2・J4）。
import { Check, Copy, Link2, Lock, LogOut, Plus, Shield, Trash2, UserMinus, Users } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type Ref } from 'react';
import type { AppBackend } from '@/backend';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  deriveSpaceCapabilities,
  isRoleDemotion,
  type AuthState,
  type InviteInfo,
  type MemberInfo,
  type MemberRole,
  type Role,
  type SpaceCapabilities,
  type SpaceSource,
} from '@/data';
import { buildAppInviteUrl } from '@/routing';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { recordTelemetryEvent } from '@/telemetry/browser';

export interface ShareSpaceDialogProps {
  readonly open: boolean;
  readonly focusDeleteSection?: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly backend: AppBackend;
  readonly auth: AuthState;
  readonly role: Role | null;
  readonly source: SpaceSource | null;
  readonly spaceId: string | null;
  readonly spaceName: string;
  readonly onOpenAuth: () => void;
  readonly onSpaceTransferred: () => void;
  readonly onSpaceRenamed?: (nextName: string) => void;
  readonly onSpaceDeleted: (deletedSpaceId: string) => Promise<void> | void;
  readonly onSpaceLeft: (leftSpaceId: string) => Promise<void> | void;
}

type ShareTab = 'invites' | 'members' | 'manage';

const ROLE_NAME: Readonly<Record<Role, string>> = {
  owner: 'オーナー',
  editor: '編集者',
  viewer: '閲覧者',
};

const DATE_FORMATTER = new Intl.DateTimeFormat('ja-JP', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function shortId(id: string): string {
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

function formatDate(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '記録なし';
  return DATE_FORMATTER.format(new Date(ms));
}

function ShareSpaceBody({
  focusDeleteSection,
  deleteHeadingRef,
  onOpenChange,
  backend,
  auth,
  role,
  caps,
  spaceId,
  spaceName,
  onOpenAuth,
  onSpaceRenamed,
  onSpaceTransferred,
  onSpaceDeleted,
  onSpaceLeft,
}: Omit<ShareSpaceDialogProps, 'open' | 'source'> & { readonly caps: SpaceCapabilities; readonly deleteHeadingRef: Ref<HTMLHeadingElement> }) {
  const dispatch = useSpaceStore((s) => s.dispatch);

  const [tab, setTab] = useState<ShareTab>(focusDeleteSection ? 'manage' : 'invites');
  const [invites, setInvites] = useState<readonly InviteInfo[]>([]);
  const [allMembers, setMembers] = useState<readonly MemberInfo[]>([]);
  const members = allMembers.filter((member) => auth.kind !== 'guest' && member.uid !== auth.uid);
  const [loading, setLoading] = useState(Boolean(spaceId && caps.canManageSharing));
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [newInviteRole, setNewInviteRole] = useState<MemberRole>('editor');
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const [renameDraft, setRenameDraft] = useState(spaceName);
  const [confirmRevokeToken, setConfirmRevokeToken] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState<MemberInfo | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [confirmDeleteSpace, setConfirmDeleteSpace] = useState(false);
  const [confirmLeaveSpace, setConfirmLeaveSpace] = useState(false);

  const reloadSharingData = useCallback(async () => {
    if (!spaceId || !caps.canManageSharing) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [invList, memList] = await Promise.all([
        backend.listInvites(spaceId),
        backend.listMembers(spaceId),
      ]);
      setInvites(invList);
      setMembers(memList);
      setLoadedAt(Date.now());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '共有情報の読み込みに失敗しました。');
    } finally {
      setLoading(false);
    }
  }, [backend, spaceId, caps.canManageSharing]);

  useEffect(() => {
    if (!spaceId || !caps.canManageSharing) return;
    let cancelled = false;
    void Promise.all([backend.listInvites(spaceId), backend.listMembers(spaceId)])
      .then(([invList, memList]) => {
        if (cancelled) return;
        setInvites(invList);
        setMembers(memList);
        setLoadedAt(Date.now());
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : '共有情報の読み込みに失敗しました。');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [backend, spaceId, caps.canManageSharing]);

  const handleCreateInvite = async () => {
    if (!spaceId || !caps.canManageSharing) return;
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const created = await backend.createInvite(spaceId, newInviteRole);
      recordTelemetryEvent('share_invite_create');
      const url = buildAppInviteUrl(created);
      setLatestInviteUrl(url);
      setNoticeMsg(`${ROLE_NAME[created.role]}用の招待リンクを発行しました（有効期限 7 日）。`);
      await reloadSharingData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '招待リンクの発行に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUrl = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(key);
      setTimeout(() => setCopiedToken((cur) => (cur === key ? null : cur)), 2000);
    } catch {
      setErrorMsg('クリップボードへのコピーに失敗しました。URL を直接選択してコピーしてください。');
    }
  };

  const handleConfirmRevoke = async () => {
    if (!spaceId || !confirmRevokeToken) return;
    const token = confirmRevokeToken;
    setConfirmRevokeToken(null);
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await backend.revokeInvite(spaceId, token);
      setNoticeMsg('招待リンクを失効しました。');
      await reloadSharingData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '招待の失効に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeMemberRole = async (memberUid: string, nextRole: MemberRole) => {
    if (!spaceId || !caps.canManageSharing) return;
    const target = members.find((m) => m.uid === memberUid);
    if (target && target.role === nextRole) return;
    const demoted = target ? isRoleDemotion(target.role, nextRole) : nextRole === 'viewer';
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await backend.updateMemberRole(spaceId, memberUid, nextRole);
      if (demoted) {
        if (res.revokedInviteIds.length > 0) {
          setNoticeMsg(
            `参加者の役割を「${ROLE_NAME[nextRole]}」へ変更し、使用していた招待リンク（${res.revokedInviteIds.length} 件）を失効しました。`,
          );
        } else {
          setNoticeMsg(
            `参加者の役割を「${ROLE_NAME[nextRole]}」へ変更しました（未失効の招待リンクはありませんでした）。`,
          );
        }
      } else {
        setNoticeMsg(`参加者の役割を「${ROLE_NAME[nextRole]}」へ変更しました。`);
      }
      await reloadSharingData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '役割の変更に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!spaceId || !confirmRemoveUid) return;
    const targetUid = confirmRemoveUid;
    setConfirmRemoveUid(null);
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await backend.removeMember(spaceId, targetUid);
      if (res.revokedInviteIds.length > 0) {
        setNoticeMsg(`参加者を外し、使用していた招待リンク（${res.revokedInviteIds.length} 件）を取り消しました。`);
      } else {
        setNoticeMsg('参加者を外しました（未失効の招待リンクはありませんでした）。');
      }
      await reloadSharingData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '参加者の削除に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferSpace = async () => {
    if (!spaceId || !transferTarget || !caps.canManageSharing || busy) return;
    const { uid } = transferTarget;
    setTransferTarget(null);
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await backend.transferSpaceOwnership(spaceId, uid);
      recordTelemetryEvent('share_owner_transfer');
      onOpenChange(false);
      onSpaceTransferred();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'オーナーの譲渡に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSpace = async () => {
    if (!caps.canRenameSpace) return;
    const trimmed = renameDraft.trim();
    if (trimmed.length === 0 || trimmed.length > 100) {
      setErrorMsg('スペース名は 1〜100 文字で入力してください。');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await dispatch({ type: 'renameSpace', name: trimmed }).done;
      onSpaceRenamed?.(trimmed);
      setNoticeMsg(`スペース名を「${trimmed}」へ変更しました。`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'スペース名の変更に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteSpace = async () => {
    if (!spaceId || !caps.canDeleteSpace) return;
    setConfirmDeleteSpace(false);
    setBusy(true);
    setErrorMsg(null);
    try {
      await backend.deleteSpace(spaceId);
      recordTelemetryEvent('space_delete');
      onOpenChange(false);
      await onSpaceDeleted(spaceId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'スペースの削除に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmLeaveSpace = async () => {
    if (!spaceId || !caps.canLeaveSpace) return;
    setConfirmLeaveSpace(false);
    setBusy(true);
    setErrorMsg(null);
    try {
      await backend.leaveSpace(spaceId);
      recordTelemetryEvent('space_leave');
      onOpenChange(false);
      await onSpaceLeft(spaceId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'スペースからの退出に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogBody>
        {errorMsg && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-board-danger-ink"
          >
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="shrink-0 underline">
              閉じる
            </button>
          </div>
        )}

        {noticeMsg && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-md border border-board-info/35 bg-board-info-subtle px-3 py-2 text-board-info"
          >
            <span>{noticeMsg}</span>
            <button type="button" onClick={() => setNoticeMsg(null)} className="shrink-0 underline">
              閉じる
            </button>
          </div>
        )}

        {!spaceId ? (
          <p className="text-muted-foreground">現在スペースが開かれていません。</p>
        ) : auth.kind === 'guest' && !caps.canManageSharing && !caps.canLeaveSpace ? (
          <div className="space-y-4">
            <div className="space-y-2 rounded-lg border bg-surface-subtle p-3.5">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <Link2 className="size-3.5 text-board-info" aria-hidden="true" />
                <span>クラウド共有はログイン後に利用できます</span>
              </div>
              <p className="leading-relaxed text-muted-foreground">
                ゲスト状態のスペースは端末内（ブラウザ保存）にのみ保存されています。招待リンクによる共同編集を使うには、Google アカウントでログインしてクラウドへスペースを取り込んでください。
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onOpenAuth();
                }}
              >
                Google でログイン
              </Button>
            </div>

            {caps.canRenameSpace && (
              <div className="space-y-2 rounded-lg border p-3.5">
                <Label htmlFor="guest-space-rename">スペース名の変更</Label>
                <div className="flex gap-2">
                  <Input
                    id="guest-space-rename"
                    value={renameDraft}
                    maxLength={100}
                    onChange={(e) => setRenameDraft(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || renameDraft.trim() === '' || renameDraft.trim() === spaceName}
                    onClick={() => void handleRenameSpace()}
                  >
                    変更
                  </Button>
                </div>
              </div>
            )}

            {caps.canDeleteSpace && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-board-danger-subtle/30 p-3.5">
                <div>
                  <h3 ref={deleteHeadingRef} tabIndex={-1} className="font-semibold text-foreground">
                    端末内のスペースを削除
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    端末内からこのスペースと履歴を削除します。
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => setConfirmDeleteSpace(true)}
                >
                  <Trash2 />
                  スペースを削除
                </Button>
              </div>
            )}
          </div>
        ) : caps.canManageSharing ? (
          <div className="space-y-4">
            <Tabs value={tab} onValueChange={(v) => setTab(v as ShareTab)}>
              <TabsList className="w-full" aria-label="共有管理タブ">
                <TabsTrigger value="invites">
                  <Link2 className="size-3" />
                  招待リンク
                </TabsTrigger>
                <TabsTrigger value="members">
                  <Users className="size-3" />
                  参加者 ({members.length + 1})
                </TabsTrigger>
                <TabsTrigger value="manage">
                  <Shield className="size-3" />
                  スペース管理
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {tab === 'invites' && (
              <div className="space-y-3">
                <div className="space-y-2.5 rounded-lg border bg-surface-subtle p-3.5">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    役割別に招待リンクを発行できます。既定の有効期限は 7 日、利用回数の上限はなく、いつでも失効できます。
                  </p>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-[160px] flex-1 space-y-1">
                      <Label htmlFor="invite-role-select">付与する役割</Label>
                      <Select
                        value={newInviteRole}
                        onValueChange={(v) => setNewInviteRole(v as MemberRole)}
                      >
                        <SelectTrigger id="invite-role-select" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="editor">編集者 (閲覧と編集)</SelectItem>
                          <SelectItem value="viewer">閲覧者 (読み取り専用)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleCreateInvite()}
                    >
                      <Plus />
                      招待リンクを発行
                    </Button>
                  </div>

                  {latestInviteUrl && (
                    <div className="space-y-1 rounded-md border bg-card p-2.5">
                      <p className="text-xs font-medium text-foreground">発行した招待リンク</p>
                      <div className="flex items-center gap-2">
                        <Input
                          aria-label="発行された招待 URL"
                          readOnly
                          value={latestInviteUrl}
                          className="font-mono text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleCopyUrl('latest', latestInviteUrl)}
                        >
                          {copiedToken === 'latest' ? <Check /> : <Copy />}
                          {copiedToken === 'latest' ? 'コピー済み' : 'コピー'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="font-semibold text-foreground">発行済みの招待一覧</h3>
                  {loading ? (
                    <p className="py-4 text-center text-muted-foreground">読み込み中...</p>
                  ) : invites.length === 0 ? (
                    <p className="rounded-md border border-dashed py-4 text-center text-muted-foreground">
                      発行済みの招待リンクはありません。
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {invites.map((inv) => {
                        const revoked = inv.revokedAt !== null;
                        const expired = !revoked && inv.expiresAt <= loadedAt;
                        const active = !revoked && !expired;
                        const url = buildAppInviteUrl(inv);
                        return (
                          <li
                            key={inv.token}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-2.5"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant={revoked ? 'danger' : expired ? 'warning' : 'success'}
                                  className="py-0 text-xs"
                                >
                                  {revoked ? '失効済み' : expired ? '期限切れ' : '有効'}
                                </Badge>
                                <Badge variant="outline" className="py-0 text-xs">
                                  {ROLE_NAME[inv.role]}
                                </Badge>
                                <span className="font-mono text-xs text-muted-foreground">
                                  {shortId(inv.token)}
                                </span>
                              </div>
                              <p className="font-mono text-xs tabular-nums text-muted-foreground">
                                期限: {formatDate(inv.expiresAt)} / 回数制限なし
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {active && (
                                <>
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() => void handleCopyUrl(inv.token, url)}
                                  >
                                    {copiedToken === inv.token ? <Check /> : <Copy />}
                                    {copiedToken === inv.token ? 'コピー済み' : 'コピー'}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() => setConfirmRevokeToken(inv.token)}
                                  >
                                    失効
                                  </Button>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {tab === 'members' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 rounded-md border bg-surface-subtle px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">スペースオーナー (あなた)</p>
                    <p className="font-mono text-xs text-muted-foreground">
                      UID: {auth.kind === 'guest' ? '-' : shortId(auth.uid)}
                    </p>
                  </div>
                  <Badge variant="info">オーナー</Badge>
                </div>

                <div className="space-y-2">
                  <div className="space-y-0.5">
                    <h3 className="font-semibold text-foreground">招待参加メンバー</h3>
                    <p className="text-xs text-muted-foreground">
                      役割を閲覧者へ下げた場合や参加者を削除した場合、その参加者が使用した未失効の招待リンクもすべて自動で失効されます。
                    </p>
                  </div>
                  {loading ? (
                    <p className="py-4 text-center text-muted-foreground">読み込み中...</p>
                  ) : members.length === 0 ? (
                    <p className="rounded-md border border-dashed py-4 text-center text-muted-foreground">
                      参加中のメンバーはまだいません。
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {members.map((m) => (
                        <li
                          key={m.uid}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-mono text-xs font-medium text-foreground" title={m.uid}>
                              {shortId(m.uid)}
                            </p>
                            <p className="font-mono text-xs text-muted-foreground">
                              参加: {formatDate(m.joinedAt)}{m.inviteId && ` / 招待: ${shortId(m.inviteId)}`}
                              {m.inviteIds.length > 1 ? `（計 ${m.inviteIds.length} 件）` : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Select
                              value={m.role}
                              disabled={busy}
                              onValueChange={(v) => void handleChangeMemberRole(m.uid, v as MemberRole)}
                            >
                              <SelectTrigger
                                aria-label={`${shortId(m.uid)} の役割`}
                                size="sm"
                                className="w-[104px]"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="editor">編集者</SelectItem>
                                <SelectItem value="viewer">閲覧者</SelectItem>
                              </SelectContent>
                            </Select>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              aria-label={`${shortId(m.uid)} にオーナーを譲渡`}
                              disabled={busy}
                              onClick={() => setTransferTarget(m)}
                            >
                              譲渡
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              aria-label={`${shortId(m.uid)} を削除`}
                              disabled={busy}
                              onClick={() => setConfirmRemoveUid(m.uid)}
                            >
                              <UserMinus />
                              削除
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {tab === 'manage' && (
              <div className="space-y-4">
                <div className="space-y-2 rounded-lg border p-3.5">
                  <Label htmlFor="cloud-space-rename">スペース名の変更</Label>
                  <p className="text-xs text-muted-foreground">
                    スペース名の変更はオーナーのみ行えます（1〜100 文字）。
                  </p>
                  <div className="flex gap-2">
                    <Input
                      id="cloud-space-rename"
                      value={renameDraft}
                      maxLength={100}
                      onChange={(e) => setRenameDraft(e.target.value)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy || renameDraft.trim() === '' || renameDraft.trim() === spaceName}
                      onClick={() => void handleRenameSpace()}
                    >
                      変更を保存
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/35 bg-board-danger-subtle/35 p-3.5">
                  <div className="min-w-0 flex-1">
                    <h3 ref={deleteHeadingRef} tabIndex={-1} className="font-semibold text-foreground">
                      スペースを削除
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      パーツ・メモ・チェック・招待・参加者を削除し、スペースを無効化します。この操作は取り消せません。
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => setConfirmDeleteSpace(true)}
                  >
                    <Trash2 />
                    スペースを削除
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2 rounded-lg border bg-surface-subtle p-3.5">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>現在の権限: {role ? ROLE_NAME[role] : '未設定'}</span>
              </div>
              <p className="leading-relaxed text-muted-foreground">
                {role === 'editor'
                  ? 'パーツ・配線・メモ・配線チェックの編集ができます。スペース名の変更、招待リンクの発行、参加者の管理、スペースの削除はオーナーのみ可能です。'
                  : '閲覧専用のため、盤面・配線チェック・チャンネルの編集はできません。'}
              </p>
            </div>

            {caps.canLeaveSpace && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground">共有スペースから退出</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    自分の参加情報だけを削除して退出します。自分が所有する別スペースや端末内データは変わりません。
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirmLeaveSpace(true)}
                >
                  <LogOut />
                  このスペースから退出
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogBody>

      <AlertDialog
        open={Boolean(confirmRevokeToken)}
        onOpenChange={(o) => {
          if (!o) setConfirmRevokeToken(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>招待リンクを失効</AlertDialogTitle>
            <AlertDialogDescription>
              この招待リンクを失効します。以後このリンクを使った新規参加や再参加はできません（すでに参加済みのメンバーは維持されます）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleConfirmRevoke()}>
              失効する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(confirmRemoveUid)}
        onOpenChange={(o) => {
          if (!o) setConfirmRemoveUid(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>参加者をスペースから削除</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmRemoveUid
                ? `参加者 (${shortId(confirmRemoveUid)}) をスペースから外します。この参加者が使用した未失効の招待リンクもすべて同時に取り消されます。`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleConfirmRemoveMember()}>
              削除する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={caps.canManageSharing && transferTarget !== null}
        onOpenChange={(open) => {
          if (!open) setTransferTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>オーナーを譲渡</AlertDialogTitle>
            <AlertDialogDescription>
              {transferTarget && `${shortId(transferTarget.uid)}（${ROLE_NAME[transferTarget.role]}）にオーナーを譲渡します。`}
              譲渡後もあなたは編集者として残ります。元に戻すには移し返してもらう必要があります。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleTransferSpace()}>
              譲渡する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDeleteSpace} onOpenChange={setConfirmDeleteSpace}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>スペースを削除</AlertDialogTitle>
            <AlertDialogDescription>
              「{spaceName}」を削除します。この操作は取り消せません。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleConfirmDeleteSpace()}>
              削除する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmLeaveSpace} onOpenChange={setConfirmLeaveSpace}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>共有スペースから退出</AlertDialogTitle>
            <AlertDialogDescription>
              「{spaceName}」から退出します。再参加するには有効な招待リンクが必要です。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="default" onClick={() => void handleConfirmLeaveSpace()}>
              退出する
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function ShareSpaceDialog({
  open,
  focusDeleteSection = false,
  onOpenChange,
  backend,
  auth,
  role,
  source,
  spaceId,
  spaceName,
  onOpenAuth,
  onSpaceRenamed,
  onSpaceTransferred,
  onSpaceDeleted,
  onSpaceLeft,
}: ShareSpaceDialogProps) {
  const deleteHeadingRef = useRef<HTMLHeadingElement>(null);
  const caps = deriveSpaceCapabilities({
    role,
    auth,
    source,
    supportsSharing: backend.supportsSharing,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-xl"
        aria-label="スペースの共有と管理"
        onOpenAutoFocus={(event) => {
          const heading = deleteHeadingRef.current;
          if (!focusDeleteSection || !heading) return;
          event.preventDefault();
          heading.focus();
        }}
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>スペースの共有・管理</DialogTitle>
            {role && (
              <Badge variant={role === 'owner' ? 'info' : 'secondary'} className="py-0 text-xs">
                {ROLE_NAME[role]}
              </Badge>
            )}
          </div>
          <DialogDescription>
            対象: {spaceName || '無題のスペース'}
            {spaceId ? ` (ID: ${shortId(spaceId)})` : ''}
          </DialogDescription>
        </DialogHeader>

        <ShareSpaceBody
          focusDeleteSection={focusDeleteSection && caps.canDeleteSpace}
          deleteHeadingRef={deleteHeadingRef}
          onOpenChange={onOpenChange}
          backend={backend}
          auth={auth}
          role={role}
          caps={caps}
          spaceId={spaceId}
          spaceName={spaceName}
          onOpenAuth={onOpenAuth}
          onSpaceRenamed={onSpaceRenamed}
          onSpaceTransferred={onSpaceTransferred}
          onSpaceDeleted={onSpaceDeleted}
          onSpaceLeft={onSpaceLeft}
        />
      </DialogContent>
    </Dialog>
  );
}
