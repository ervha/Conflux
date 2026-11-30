// パーツの追加・編集ダイアログ（P07・3.2 欄単位後勝ち・3.4 ごみ箱連携）。
// - 編集は利用者が変更した項目だけを editPart で保存する。
// - 編集中に他クライアントが同じパーツを変えた場合はインライン通知のみ出し、競合ダイアログは出さない。
import { Textarea } from '@/components/ui/textarea';
import { AlertCircle, Info, Lock, Plus, X } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { orderedParts } from '@/data';
import {
  CUBE_CATEGORIES,
  CUBE_TYPES,
  CubeType,
  checkPart,
  getCubesByCategory,
  type CubeTypeId,
  type Part,
} from '@/domain';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { ConnectRowsSection } from './ConnectRowsSection';
import { CubeParamsSection } from './CubeParamsSection';
import {
  applyCubeTypeTransition,
  buildCandidatePart,
  buildNewPartFormValues,
  classifyPartIssues,
  computeNewPartPosition,
  computePartEdits,
  createPartFormResolver,
  parseTagsInput,
  partToFormValues,
  summarizeExternalPartChanges,
  type PartDraftMeta,
  type PartEditorTarget,
  type PartFormValues,
} from './partFormModel';

export interface PartEditorSession {
  readonly spaceId: string | null;
  readonly nonce: number;
  readonly target: PartEditorTarget;
  readonly initialMeta: PartDraftMeta;
  readonly basePart: Part | null;
}

export interface PartEditDialogProps {
  readonly session: PartEditorSession | null;
  readonly onClose: () => void;
}

function PartEditFormBody({
  session,
  onClose,
}: {
  readonly session: PartEditorSession;
  readonly onClose: () => void;
}) {
  const canEdit = useSpaceStore((s) => s.canEdit);
  const content = useSpaceStore((s) => s.content);
  const dispatch = useSpaceStore((s) => s.dispatch);

  const isCreate = session.target.mode === 'create';
  const latestPart = !isCreate && session.basePart ? content.parts.get(session.basePart.id) : undefined;
  const deletedExternally = !isCreate && session.basePart !== null && latestPart === undefined;
  const externalChangedLabels = useMemo(() => {
    if (isCreate || !session.basePart || !latestPart) return [];
    return summarizeExternalPartChanges(session.basePart, latestPart);
  }, [isCreate, session.basePart, latestPart]);

  const initialValues = useMemo(
    () =>
      session.basePart
        ? partToFormValues(session.basePart)
        : buildNewPartFormValues(
            session.target.mode === 'create' ? session.target.cubeType : CubeType.commonOther,
          ),
    [session],
  );

  const resolver = useMemo(() => createPartFormResolver(session.initialMeta), [session.initialMeta]);

  const {
    control,
    register,
    handleSubmit,
    getValues,
    setValue,
    reset,
    formState: { dirtyFields },
  } = useForm<PartFormValues>({
    defaultValues: initialValues,
    resolver,
    mode: 'onChange',
  });

  const watched = useWatch({ control }) as PartFormValues;
  const currentCubeType = watched.cubeType ?? initialValues.cubeType;
  const currentTags = watched.tags ?? initialValues.tags;

  const [tagDraft, setTagDraft] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicateCount, setDuplicateCount] = useState(0);

  const spaceParts = useMemo(() => orderedParts(content), [content]);
  const spaceTagSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const p of spaceParts) {
      for (const tag of Object.keys(p.tags)) set.add(tag);
    }
    return [...set].sort().filter((tag) => !currentTags.includes(tag));
  }, [spaceParts, currentTags]);

  const liveCheck = useMemo(
    () => checkPart(buildCandidatePart(watched, session.initialMeta)),
    [watched, session.initialMeta],
  );
  const classifiedIssues = useMemo(
    () => classifyPartIssues(liveCheck.ok ? [] : liveCheck.issues),
    [liveCheck],
  );

  const inputsDisabled = !canEdit || deletedExternally;
  const canSave = !inputsDisabled && liveCheck.ok;

  const cubeDef = CUBE_TYPES[currentCubeType];
  const isMessagePack = currentCubeType === CubeType.messagePack;
  const visibilityLabel = isMessagePack ? '表示' : 'パーツを表示';
  const accessLabel = isMessagePack ? 'アクセス機能' : 'アクセス機能を有効';
  const connectLabel = isMessagePack ? '送受信' : '初期「無効」状態にする';
  const categories = useMemo(() => getCubesByCategory(), []);

  const handleCubeTypeChange = (nextCubeType: CubeTypeId) => {
    if (inputsDisabled) return;
    const current = getValues();
    const transitioned = applyCubeTypeTransition(current, nextCubeType, {
      mode: session.target.mode,
      visibleDirty: Boolean(dirtyFields.isVisible),
      isConnectEnabledDirty: Boolean(dirtyFields.isConnectEnabled),
    });
    reset(transitioned, {
      keepDirty: true,
      keepTouched: true,
    });
  };

  const handleAddTags = (raw: string) => {
    if (inputsDisabled) return;
    const parsed = parseTagsInput(raw);
    if (parsed.length === 0) return;
    const next = [...currentTags];
    let changed = false;
    for (const tag of parsed) {
      if (!next.includes(tag)) {
        next.push(tag);
        changed = true;
      }
    }
    if (changed) {
      setValue('tags', next, { shouldDirty: true, shouldValidate: true });
    }
    setTagDraft('');
  };

  const handleTagInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddTags(tagDraft);
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    if (inputsDisabled) return;
    setValue(
      'tags',
      currentTags.filter((t) => t !== tagToRemove),
      { shouldDirty: true, shouldValidate: true },
    );
  };

  const handleDuplicate = () => {
    const store = useSpaceStore.getState();
    if (session.target.mode !== 'edit' || store.spaceId !== session.spaceId || !store.canEdit) return;
    if (!store.content.parts.has(session.target.partId)) return;
    try {
      store.dispatch({ type: 'duplicatePart', id: session.target.partId });
      setSubmitError(null);
      setDuplicateCount((count) => count + 1);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'パーツの複製に失敗しました。');
    }
  };

  const onValid = (values: PartFormValues) => {
    setSubmitError(null);
    const storeState = useSpaceStore.getState();
    if (!storeState.canEdit) {
      setSubmitError('閲覧専用のため保存できません。');
      return;
    }

    const candidate = buildCandidatePart(values, session.initialMeta);
    const checked = checkPart(candidate);
    if (!checked.ok) return;

    try {
      if (isCreate) {
        const latestParts = [...storeState.content.parts.values()];
        const pos = computeNewPartPosition(latestParts, checked.part);
        dispatch({
          type: 'addPart',
          part: {
            ...checked.part,
            x: pos.x,
            y: pos.y,
          },
        });
        onClose();
        return;
      }

      if (!session.basePart) return;
      const currentLatest = storeState.content.parts.get(session.basePart.id);
      if (!currentLatest) {
        setSubmitError('対象のパーツが削除されたため保存できません。');
        return;
      }

      const edits = computePartEdits(session.basePart, checked.part, currentLatest);
      if (edits.length > 0) {
        dispatch({
          type: 'editPart',
          id: session.basePart.id,
          edits,
        });
      }
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'パーツの保存に失敗しました。');
    }
  };

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(onValid)(e)} className="flex min-h-0 flex-col">
      <div className="space-y-4 p-5 md:max-h-[68dvh] md:overflow-y-auto md:overscroll-contain text-xs">
        {!canEdit && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border bg-muted/60 px-3 py-2 text-xs text-muted-foreground"
          >
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>閲覧専用のためパーツの追加・編集はできません</span>
          </div>
        )}

        {deletedExternally && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-xs text-board-danger-ink"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              このパーツは他の操作で削除（ごみ箱へ移動）されたため保存できません。
            </span>
          </div>
        )}

        {!deletedExternally && externalChangedLabels.length > 0 && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-md border border-board-info/40 bg-board-info-subtle px-3 py-2 text-xs text-board-info"
          >
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              編集開始後に他の操作で更新されました（変更項目: {externalChangedLabels.join('・')}）。保存時はあなたが変更した項目だけを反映し、未変更の項目は相手の値を保ちます。
            </span>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-xs text-board-danger-ink"
          >
            {submitError}
          </div>
        )}

        {/* 1. パーツ名・キューブ種別 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="part-edit-name">
              パーツ名 <span className="text-board-danger-ink">*</span>
            </Label>
            <Input
              id="part-edit-name"
              maxLength={200}
              disabled={inputsDisabled}
              placeholder="例: 開始スイッチ"
              aria-invalid={classifiedIssues.nameIssues.length > 0}
              {...register('name')}
            />
            {classifiedIssues.nameIssues.map((issue, idx) => (
              <p key={idx} role="alert" className="text-xs text-board-danger-ink">
                {issue.message}
              </p>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="part-edit-cube-type">キューブ種別</Label>
            <Controller
              name="cubeType"
              control={control}
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(v) => handleCubeTypeChange(v as CubeTypeId)}
                  disabled={inputsDisabled}
                >
                  <SelectTrigger
                    id="part-edit-cube-type"
                    className="w-full"
                    aria-label="キューブ種別"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map(({ category, cubes }) => (
                      <SelectGroup key={category}>
                        <SelectLabel>{CUBE_CATEGORIES[category].label}</SelectLabel>
                        {cubes.map((cube) => (
                          <SelectItem key={cube} value={cube}>
                            {CUBE_TYPES[cube].label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
        </div>

        {/* 2. 固有パラメータ */}
        <CubeParamsSection
          cubeType={currentCubeType}
          control={control}
          disabled={inputsDisabled}
          paramIssues={classifiedIssues.paramIssues}
        />

        <Separator />

        {/* 3. コネクト設定 */}
        <ConnectRowsSection
          cubeType={currentCubeType}
          control={control}
          getValues={getValues}
          disabled={inputsDisabled}
          spaceParts={spaceParts}
          memos={content.memos}
          rowIssues={classifiedIssues.rowIssues}
          connectListIssues={classifiedIssues.connectListIssues}
        />

        <Separator />

        {/* 4. 基本状態設定 */}
        <section className="space-y-2.5 rounded-lg border bg-surface-subtle/50 p-3" aria-label="基本状態設定">
          <h3 className="text-xs font-semibold text-foreground">基本状態設定</h3>
          <div className={isMessagePack ? 'grid gap-2.5' : 'grid grid-cols-1 gap-2.5 sm:grid-cols-2'}>
            <Controller
              name="isVisible"
              control={control}
              render={({ field }) => (
                <label className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
                  <span className="font-medium text-foreground">{visibilityLabel}</span>
                  <Switch
                    aria-label={visibilityLabel}
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    disabled={inputsDisabled}
                  />
                </label>
              )}
            />

            {cubeDef.touchableSupported && (
              <Controller
                name="isTouchable"
                control={control}
                render={({ field }) => (
                  <label className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
                    <span className="font-medium text-foreground">接触判定を有効</span>
                    <Switch
                      aria-label="接触判定を有効"
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={inputsDisabled}
                    />
                  </label>
                )}
              />
            )}

            {cubeDef.accessibleSupported && (
              <Controller
                name="isAccessible"
                control={control}
                render={({ field }) => (
                  <label className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
                    <span className="font-medium text-foreground">{accessLabel}</span>
                    <Switch
                      aria-label={accessLabel}
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={inputsDisabled}
                    />
                  </label>
                )}
              />
            )}

            <Controller
              name="isConnectEnabled"
              control={control}
              render={({ field }) => (
                <label className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
                  <div className="min-w-0">
                    <span className="block font-medium text-foreground">{connectLabel}</span>
                    {!isMessagePack && (
                      <span className="block text-xs text-muted-foreground">
                        有効化を受信するまで動作しません
                      </span>
                    )}
                  </div>
                  <Switch
                    aria-label={connectLabel}
                    checked={isMessagePack ? field.value : !field.value}
                    onCheckedChange={(checked) => field.onChange(isMessagePack ? checked : !checked)}
                    disabled={inputsDisabled}
                  />
                </label>
              )}
            />
          </div>
        </section>

        {/* 5. タグ */}
        <section className="space-y-2" aria-label="タグ">
          <Label htmlFor="part-tag-input">タグ</Label>
          <div className="flex items-center gap-1.5">
            <Input
              id="part-tag-input"
              value={tagDraft}
              disabled={inputsDisabled}
              placeholder="タグを入力（カンマ区切り可）"
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={handleTagInputKeyDown}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={inputsDisabled || tagDraft.trim() === ''}
              onClick={() => handleAddTags(tagDraft)}
            >
              <Plus />
              タグを追加
            </Button>
          </div>
          {currentTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {currentTags.map((tag) => (
                <Badge key={tag} variant="secondary" className="gap-1 rounded-sm py-0.5 pr-1">
                  <span>{tag}</span>
                  <button
                    type="button"
                    disabled={inputsDisabled}
                    aria-label={`タグ「${tag}」を削除`}
                    onClick={() => handleRemoveTag(tag)}
                    className="inline-flex size-3.5 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none"
                  >
                    <X className="size-2.5" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          {spaceTagSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <span className="text-muted-foreground">スペース内のタグ:</span>
              {spaceTagSuggestions.map((tag) => (
                <Button
                  key={tag}
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={inputsDisabled}
                  onClick={() => handleAddTags(tag)}
                  className="h-5 px-1.5 text-xs"
                >
                  #{tag}
                </Button>
              ))}
            </div>
          )}
          {classifiedIssues.tagIssues.map((issue, idx) => (
            <p key={idx} role="alert" className="text-xs text-board-danger-ink">
              {issue.message}
            </p>
          ))}
        </section>

        {/* 6. 説明 */}
        <div className="space-y-1.5">
          <Label htmlFor="part-edit-description">使用目的 / 動作内容</Label>
          <Textarea
            id="part-edit-description"
            rows={3}
            maxLength={2000}
            disabled={inputsDisabled}
            placeholder="例: レバーを引くとゲートが開くギミック"
            {...register('description')}
          />
        </div>

        {classifiedIssues.otherIssues.length > 0 && (
          <div
            role="alert"
            className="space-y-1 rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-xs text-board-danger-ink"
          >
            {classifiedIssues.otherIssues.map((issue, idx) => (
              <p key={idx}>{issue.message}</p>
            ))}
          </div>
        )}
      </div>

      {!isCreate && duplicateCount > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          保存済みの設定で {duplicateCount} 件複製しました。
        </p>
      )}
      <DialogFooter>
        {!isCreate && (
          <Button type="button" variant="outline" size="sm" disabled={inputsDisabled} onClick={handleDuplicate}>
            複製
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          キャンセル
        </Button>
        <Button type="submit" size="sm" disabled={!canSave}>
          保存
        </Button>
      </DialogFooter>
    </form>
  );
}

export function PartEditDialog({ session, onClose }: PartEditDialogProps) {
  const open = session !== null;
  const isCreate = session?.target.mode === 'create';

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-2xl"
        aria-label={isCreate ? 'パーツを追加' : 'パーツを編集'}
      >
        <DialogHeader>
          <DialogTitle>{isCreate ? 'パーツを追加' : 'パーツを編集'}</DialogTitle>
          <DialogDescription>
            {isCreate
              ? '新規パーツの名称、固有パラメータ、コネクト設定を入力して盤面へ追加します。'
              : '変更した項目だけを保存します。未変更の項目は他の変更を保ちます。'}
          </DialogDescription>
        </DialogHeader>

        {session && (
          <PartEditFormBody key={session.nonce} session={session} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
