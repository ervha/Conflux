import type { ConnectDirection, ConnectTypeId, CubeCategoryId, CubeTypeId } from '@/domain';

/** 仕様の確認状態。Issue #40 の実機調査と対応する。 */
export type VerificationStatus = 'verified' | 'documented' | 'unverified';

/** パーツごとに確認状態を記録する 4 つの観点。 */
export type VerificationAspectKey = 'send' | 'receive' | 'params' | 'behavior';

export interface VerificationRecord {
  readonly status: VerificationStatus;
  readonly note: string;
  readonly checkedAt?: string;
  readonly evidenceRef?: string;
}

export interface PartSupplement {
  readonly role: string;
  readonly usageNotes: readonly string[];
  readonly verification: Readonly<Record<VerificationAspectKey, VerificationRecord>>;
}

export interface NumberParameterSpec {
  readonly kind: 'number';
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  readonly affectsSimulation: boolean;
}

export interface ChoiceOptionSpec {
  readonly id: string;
  readonly label: string;
}

export interface ChoiceParameterSpec {
  readonly kind: 'choice';
  readonly key: string;
  readonly label: string;
  readonly options: readonly ChoiceOptionSpec[];
  readonly defaultId: string;
  readonly defaultLabel: string;
  readonly affectsSimulation: boolean;
}

export type ParameterSpec = NumberParameterSpec | ChoiceParameterSpec;

export interface ConnectOptionSpec {
  readonly id: ConnectTypeId;
  readonly label: string;
  readonly shortLabel: string;
  readonly menuLabel: string | null;
  readonly basicState: boolean;
}

export interface InitialStatesSpec {
  readonly isVisible: boolean;
  readonly initialDisabled: boolean;
  readonly isTouchable: boolean;
  readonly isAccessible: boolean;
}

export interface PartSpecEntry {
  readonly id: CubeTypeId;
  readonly label: string;
  readonly category: CubeCategoryId;
  readonly categoryLabel: string;
  readonly maxSend: number;
  readonly maxReceive: number;
  readonly touchableSupported: boolean;
  readonly accessibleSupported: boolean;
  readonly isArea: boolean;
  readonly initialStates: InitialStatesSpec;
  readonly sendOptions: readonly ConnectOptionSpec[];
  readonly specificReceiveOptions: readonly ConnectOptionSpec[];
  readonly commonReceiveOptions: readonly ConnectOptionSpec[];
  readonly allReceiveOptions: readonly ConnectOptionSpec[];
  readonly parameters: readonly ParameterSpec[];
  readonly role: string;
  readonly usageNotes: readonly string[];
  readonly verificationStatus: VerificationStatus;
  readonly verification: Readonly<Record<VerificationAspectKey, VerificationRecord>>;
}

export interface CategoryGroup {
  readonly category: CubeCategoryId;
  readonly label: string;
  readonly parts: readonly PartSpecEntry[];
}

export interface ConnectTypeEntry {
  readonly id: ConnectTypeId;
  readonly direction: ConnectDirection;
  readonly label: string;
  readonly shortLabel: string;
  readonly menuLabel: string | null;
  readonly basicState: boolean;
  readonly offeredInEditor: boolean;
  readonly supportedCubeTypes: readonly CubeTypeId[];
  readonly verificationStatus: VerificationStatus;
}

export interface CatalogFilter {
  readonly query: string;
  readonly category: CubeCategoryId | 'all';
  readonly status: VerificationStatus | 'all';
  readonly connectType: ConnectTypeId | 'all';
}

export type VerificationCounts = Readonly<Record<VerificationStatus, number>>;
