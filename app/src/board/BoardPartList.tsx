import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { CUBE_TYPE_IDS, getCubeLabel, type Part } from '@/domain';
import { parseTagsInput } from '@/parts';
import { useBoardStore } from '@/stores/useBoardStore';
import { useSpaceStore } from '@/stores/useSpaceStore';

interface BoardPartListProps {
  readonly open: boolean;
  readonly parts: readonly Part[];
  readonly onEditPart: (id: Part['id']) => void;
  readonly onCreateTemplate?: (() => void) | undefined;
  readonly onDeleteParts: (ids: readonly Part['id'][]) => void;
}

export function BoardPartList({ open, parts, onEditPart, onDeleteParts, onCreateTemplate }: BoardPartListProps) {
  const [query, setQuery] = useState('');
  const [cubeType, setCubeType] = useState('');
  const [tag, setTag] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const canEdit = useSpaceStore((s) => s.canEdit);
  const dispatch = useSpaceStore((s) => s.dispatch);
  const togglePartSelection = useBoardStore((s) => s.togglePartSelection);
  const clearSelection = useBoardStore((s) => s.selectPart);
  const selectedIds = useBoardStore(useShallow((s) => s.nodes.filter((node) => node.selected).map((node) => node.id)));

  if (!open) return null;

  const selection = new Set(selectedIds);
  const selected = parts.filter((part) => selection.has(part.id));
  const ids = selected.map((part) => part.id);
  const single = selected.length === 1 ? selected[0] : undefined;
  const tags = [...new Set(parts.flatMap((part) => Object.keys(part.tags)))].sort();
  const selectedTags = new Set(selected.flatMap((part) => Object.keys(part.tags)));
  const term = query.trim().toLowerCase();
  const matches = parts.filter((part) => (
    part.name.toLowerCase().includes(term)
    && (!cubeType || part.cubeType === cubeType)
    && (!tag || Object.hasOwn(part.tags, tag))
  ));
  const hiddenCount = selected.length - matches.filter((part) => selection.has(part.id)).length;
  const typedTag = tagDraft.trim();
  const canAddTag = typedTag !== '' && parseTagsInput(typedTag)[0] === typedTag;

  return (
    <section aria-label="パーツ一覧" className="absolute inset-0 overflow-y-auto overscroll-contain bg-card">
      <div className="mx-auto flex max-w-4xl flex-col gap-3 p-3 sm:p-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Input
            type="search"
            aria-label="パーツ名"
            placeholder="パーツ名で検索"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="col-span-2 sm:col-span-1"
          />
          <NativeSelect aria-label="種別で絞り込む" value={cubeType} onChange={(event) => setCubeType(event.target.value)}>
            <option value="">すべての種別</option>
            {CUBE_TYPE_IDS.map((type) => <option key={type} value={type}>{getCubeLabel(type)}</option>)}
          </NativeSelect>
          <NativeSelect aria-label="タグで絞り込む" value={tag} onChange={(event) => setTag(event.target.value)}>
            <option value="">すべてのタグ</option>
            {tags.map((name) => <option key={name} value={name}>{name}</option>)}
            {tag && !tags.includes(tag) && <option value={tag}>{tag}</option>}
          </NativeSelect>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-sm text-muted-foreground">
            {matches.length} 件表示・{selected.length} 件選択
            {hiddenCount > 0 && `（表示外 ${hiddenCount} 件）`}
          </p>
          {selected.length > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={() => clearSelection(null)}>
              選択を解除
            </Button>
          )}
          {onCreateTemplate && (
            <Button type="button" size="sm" variant="outline" disabled={selected.length === 0} onClick={onCreateTemplate}>
              選択中のパーツから作成
            </Button>
          )}
          {onCreateTemplate && selected.length === 0 && (
            <p className="text-xs text-muted-foreground">テンプレートを作成するにはパーツを選択してください。</p>
          )}
          {canEdit && single && (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => onEditPart(single.id)}>パーツを編集</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => dispatch({ type: 'duplicatePart', id: single.id })}>
                複製
              </Button>
            </>
          )}
          {canEdit && selected.length > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={() => onDeleteParts(ids)}>
              選択したパーツを削除
            </Button>
          )}
        </div>
        {canEdit && selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="一括操作するタグ"
              placeholder="タグ名"
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
              className="w-full sm:w-48"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canAddTag}
              onClick={() => dispatch({ type: 'bulkAddTag', ids, tag: typedTag })}
            >
              タグを一括追加
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!selectedTags.has(typedTag)}
              onClick={() => dispatch({ type: 'bulkRemoveTag', ids, tag: typedTag })}
            >
              タグを一括削除
            </Button>
          </div>
        )}

        {matches.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            {parts.length === 0 ? 'パーツがありません' : '一致するパーツがありません'}
          </p>
        ) : (
          <ul aria-label="パーツ" className="divide-y rounded-lg border">
            {matches.map((part) => {
              const checked = selection.has(part.id);
              return (
                <li key={part.id} className={checked ? 'bg-accent' : undefined}>
                  <label className="flex cursor-pointer items-start gap-3 p-3">
                    <Checkbox
                      className="mt-0.5"
                      aria-label={part.name}
                      checked={checked}
                      onCheckedChange={() => togglePartSelection(part.id)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="wrap-anywhere text-sm font-medium">{part.name}</span>
                      <span className="text-xs text-muted-foreground">{getCubeLabel(part.cubeType)}</span>
                      {Object.keys(part.tags).length > 0 && (
                        <span className="flex flex-wrap gap-1">
                          {Object.keys(part.tags).sort().map((name) => (
                            <Badge key={name} variant="secondary" className="max-w-full whitespace-normal wrap-anywhere">
                              {name}
                            </Badge>
                          ))}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
