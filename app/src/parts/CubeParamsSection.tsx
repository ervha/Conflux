// キューブ種別ごとの固有パラメータ入力欄（P07）。
// 入力範囲と単位は @/domain の NUMBER_PARAMS / CHOICE_PARAMS を参照し、画面側へ複製しない。
import { Controller, type Control } from 'react-hook-form';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ACTION_TYPES,
  ACTION_TYPE_IDS,
  CHOICE_PARAMS,
  CubeType,
  MINE_DIRECTIONS,
  MINE_DIRECTION_IDS,
  NUMBER_PARAMS,
  SOUND_EFFECTS_A,
  SOUND_EFFECTS_B,
  SOUND_EFFECT_A_IDS,
  SOUND_EFFECT_B_IDS,
  TEXT_EFFECTS,
  TEXT_EFFECT_IDS,
  type CubeTypeId,
  type NumberParamKey,
  type PartIssue,
} from '@/domain';
import type { PartFormValues } from './partFormModel';

export interface CubeParamsSectionProps {
  readonly cubeType: CubeTypeId;
  readonly control: Control<PartFormValues>;
  readonly disabled: boolean;
  readonly paramIssues: ReadonlyMap<string, readonly PartIssue[]>;
}

function NonSimBadge({ affectsSimulation }: { readonly affectsSimulation: boolean }) {
  if (affectsSimulation) return null;
  return (
    <Badge
      variant="outline"
      className="rounded-[4px] py-0 text-[10px] font-normal text-muted-foreground"
    >
      シミュレーションに影響しない
    </Badge>
  );
}

function FieldIssueList({ issues }: { readonly issues: readonly PartIssue[] | undefined }) {
  if (!issues || issues.length === 0) return null;
  return (
    <div className="space-y-0.5 text-[11px] text-board-danger-ink">
      {issues.map((issue, idx) => (
        <p key={idx} role="alert">
          {issue.message}
        </p>
      ))}
    </div>
  );
}

function NumberParamField({
  paramKey,
  control,
  disabled,
  issues,
}: {
  readonly paramKey: NumberParamKey;
  readonly control: Control<PartFormValues>;
  readonly disabled: boolean;
  readonly issues: readonly PartIssue[] | undefined;
}) {
  const def = NUMBER_PARAMS[paramKey];
  const inputId = `part-param-${paramKey}`;
  const hasError = Boolean(issues && issues.length > 0);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <Label htmlFor={inputId}>
          <span>{def.label}</span>
          <span className="font-mono text-[10.5px] font-normal tabular-nums text-muted-foreground">
            ({def.min}〜{def.max}
            {def.unit})
          </span>
        </Label>
        <NonSimBadge affectsSimulation={def.affectsSimulation} />
      </div>
      <Controller
        name={paramKey}
        control={control}
        render={({ field }) => (
          <div className="flex items-center gap-1.5">
            <Input
              id={inputId}
              type="number"
              step={1}
              value={field.value}
              onChange={(e) => field.onChange(e.target.value)}
              onBlur={field.onBlur}
              disabled={disabled}
              aria-invalid={hasError}
            />
            {def.unit !== '' && (
              <span className="shrink-0 text-xs text-muted-foreground">{def.unit}</span>
            )}
          </div>
        )}
      />
      <FieldIssueList issues={issues} />
    </div>
  );
}

function ChoiceParamField<K extends 'textEffect' | 'soundEffect' | 'mineDirection' | 'actionType'>({
  paramKey,
  control,
  disabled,
  issues,
  options,
}: {
  readonly paramKey: K;
  readonly control: Control<PartFormValues>;
  readonly disabled: boolean;
  readonly issues: readonly PartIssue[] | undefined;
  readonly options: readonly { readonly id: string; readonly label: string }[];
}) {
  const def = CHOICE_PARAMS[paramKey];
  const triggerId = `part-param-${paramKey}`;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <Label htmlFor={triggerId}>{def.label}</Label>
        <NonSimBadge affectsSimulation={def.affectsSimulation} />
      </div>
      <Controller
        name={paramKey}
        control={control}
        render={({ field }) => (
          <Select
            value={field.value}
            onValueChange={(v) => field.onChange(v)}
            disabled={disabled}
          >
            <SelectTrigger id={triggerId} className="w-full" aria-label={def.label}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((opt) => (
                <SelectItem key={opt.id} value={opt.id}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <FieldIssueList issues={issues} />
    </div>
  );
}

export function CubeParamsSection({
  cubeType,
  control,
  disabled,
  paramIssues,
}: CubeParamsSectionProps) {
  switch (cubeType) {
    case CubeType.counter:
      return (
        <div className="rounded-lg border bg-surface-subtle/50 p-3">
          <NumberParamField
            paramKey="targetCount"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('targetCount')}
          />
        </div>
      );
    case CubeType.delay:
      return (
        <div className="rounded-lg border bg-surface-subtle/50 p-3">
          <NumberParamField
            paramKey="delaySeconds"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('delaySeconds')}
          />
        </div>
      );
    case CubeType.timerA:
    case CubeType.timerB:
      return (
        <div className="grid grid-cols-1 gap-3 rounded-lg border bg-surface-subtle/50 p-3 sm:grid-cols-2">
          {([
            cubeType === CubeType.timerA ? 'timerSendSeconds' : 'timerInitialSeconds',
            'timerAddSeconds',
            'timerSubSeconds',
          ] as const).map((paramKey) => (
            <NumberParamField
              key={paramKey}
              paramKey={paramKey}
              control={control}
              disabled={disabled}
              issues={paramIssues.get(paramKey)}
            />
          ))}
        </div>
      );
    case CubeType.textEffect:
      return (
        <div className="rounded-lg border bg-surface-subtle/50 p-3">
          <ChoiceParamField
            paramKey="textEffect"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('textEffect')}
            options={TEXT_EFFECT_IDS.map((id) => ({ id, label: TEXT_EFFECTS[id] }))}
          />
        </div>
      );
    case CubeType.soundA:
      return (
        <div className="rounded-lg border bg-surface-subtle/50 p-3">
          <ChoiceParamField
            paramKey="soundEffect"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('soundEffect')}
            options={SOUND_EFFECT_A_IDS.map((id) => ({ id, label: SOUND_EFFECTS_A[id] }))}
          />
        </div>
      );
    case CubeType.soundB:
      return (
        <div className="rounded-lg border bg-surface-subtle/50 p-3">
          <ChoiceParamField
            paramKey="soundEffect"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('soundEffect')}
            options={SOUND_EFFECT_B_IDS.map((id) => ({ id, label: SOUND_EFFECTS_B[id] }))}
          />
        </div>
      );
    case CubeType.transferGate:
    case CubeType.teleporter:
      return (
        <div className="rounded-lg border bg-surface-subtle/50 p-3">
          <NumberParamField
            paramKey="teleportNum"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('teleportNum')}
          />
        </div>
      );
    case CubeType.floatingMine:
      return (
        <div className="space-y-3 rounded-lg border bg-surface-subtle/50 p-3">
          <ChoiceParamField
            paramKey="mineDirection"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('mineDirection')}
            options={MINE_DIRECTION_IDS.map((id) => ({ id, label: MINE_DIRECTIONS[id] }))}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NumberParamField
              paramKey="mineReturnTime"
              control={control}
              disabled={disabled}
              issues={paramIssues.get('mineReturnTime')}
            />
            <NumberParamField
              paramKey="mineDistance"
              control={control}
              disabled={disabled}
              issues={paramIssues.get('mineDistance')}
            />
          </div>
        </div>
      );
    case CubeType.actionArea:
      return (
        <div className="rounded-lg border bg-surface-subtle/50 p-3">
          <ChoiceParamField
            paramKey="actionType"
            control={control}
            disabled={disabled}
            issues={paramIssues.get('actionType')}
            options={ACTION_TYPE_IDS.map((id) => ({ id, label: ACTION_TYPES[id] }))}
          />
        </div>
      );
    default:
      return null;
  }
}
