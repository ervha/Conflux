// 画面が使う入口。1つのセッションは、作ったときのスペース ID にだけ読み書きする。
// 「いま選んでいるスペース」は持たないので、画面の切り替えで書き込み先が変わらない（#31）。
import { toChanges, type Command } from './commands.ts';
import type { Client } from './emulator.ts';
import { PER_PART, open, type SpaceHandle, type Strategy, type WriteStats } from './layouts.ts';
import { fetchRole, type Role } from './sharing.ts';
import { invert, type UndoEntry } from './undo.ts';

export type SaveStatus = 'saving' | 'saved' | 'cached' | 'error';

export class SpaceSession {
  readonly spaceId: string;
  readonly handle: SpaceHandle;
  readonly role: Role;
  lastError: unknown;
  private readonly undoStack: UndoEntry[] = [];
  private readonly redoStack: UndoEntry[] = [];

  private constructor(spaceId: string, role: Role, handle: SpaceHandle) {
    this.spaceId = spaceId;
    this.role = role;
    this.handle = handle;
  }

  /** 保存してあった役割は受け取らない。開くたびにサーバーから求める。 */
  static async open(client: Client, spaceId: string, strategy: Strategy = PER_PART): Promise<SpaceSession> {
    const role = await fetchRole(client, spaceId);
    if (!role) throw new Error('no access');
    const handle = open(client, spaceId, strategy);
    await handle.ready;
    return new SpaceSession(spaceId, role, handle);
  }

  get canEdit(): boolean {
    return this.role !== 'viewer';
  }

  /** 画面に出す保存状態。現行は失敗が利用者に分からない。 */
  saveStatus(): SaveStatus {
    if (this.lastError) return 'error';
    const meta = this.handle.meta();
    if (meta.hasPendingWrites) return 'saving';
    return meta.fromCache ? 'cached' : 'saved';
  }

  dispatch(command: Command): { stats: WriteStats; done: Promise<void> } {
    // 画面の権限確認。これとは別に、ルールでも拒否する。
    if (!this.canEdit) throw new Error('read only');
    const before = this.handle.state();
    const forward = toChanges(before, command);
    this.undoStack.push({ forward, before });
    this.redoStack.length = 0;
    return this.send(forward);
  }

  undo() {
    return this.revert(this.undoStack, this.redoStack);
  }

  redo() {
    return this.revert(this.redoStack, this.undoStack);
  }

  private revert(from: UndoEntry[], to: UndoEntry[]) {
    const entry = from.pop();
    if (!entry) return undefined;
    const current = this.handle.state();
    const { changes, skipped } = invert(entry, current);
    to.push({ forward: changes, before: current });
    return { ...this.send(changes), skipped };
  }

  private send(changes: Parameters<SpaceHandle['apply']>[0]) {
    const result = this.handle.apply(changes);
    const done = result.done.catch((error) => {
      this.lastError = error;
      throw error;
    });
    done.catch(() => undefined);
    return { stats: result.stats, done };
  }

  close(): void {
    this.handle.close();
  }
}
