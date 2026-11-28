import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthDialog, LoginMigrationDialog } from '@/auth';
import { LocalPreviewBackend } from '@/backend';
import type { LoginPlan } from '@/data';
import { CubeType, createPart } from '@/domain';

describe('AuthDialog（P12・論点 3）', () => {
  it('ポップアップ遮断時にリダイレクトフォールバックを表示する', async () => {
    const backend = new LocalPreviewBackend({
      initialAuth: 'guest',
      simulatePopupBlocked: true,
    });

    render(
      <AuthDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        auth={backend.getAuth()}
        onGoogleAuthenticated={vi.fn()}
        onSignedOut={vi.fn()}
      />,
    );

    expect(screen.getByText('ゲスト（未ログイン）')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Google でログイン' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ポップアップがブロックされました');
    expect(screen.getByRole('button', { name: 'リダイレクト方式でログイン' })).toBeInTheDocument();
  });

  it('匿名→Google 紐付けで already-in-use 時に既存アカウント再ログイン導線を出す（P12）', async () => {
    const backend = new LocalPreviewBackend({
      initialAuth: 'anonymous',
      simulateAlreadyInUse: true,
    });
    const onGoogleAuthenticated = vi.fn();

    render(
      <AuthDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        auth={backend.getAuth()}
        onGoogleAuthenticated={onGoogleAuthenticated}
        onSignedOut={vi.fn()}
      />,
    );

    expect(screen.getByText('匿名ログイン')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Google アカウントに紐付ける' }));

    expect(await screen.findByText('既存の Google アカウントが見つかりました')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '既存の Google アカウントでログインし直す' }));

    await waitFor(() => {
      expect(onGoogleAuthenticated).toHaveBeenCalledTimes(1);
    });
    expect(backend.getAuth().kind).toBe('google');
  });
});

describe('LoginMigrationDialog（J1・3.6）', () => {
  it('取り込む / コピーとして残す / 取り込まない を選んで実行でき、同名スペース警告を表示する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    const idA = await backend.createSpace('ローカル専用回路');
    const idB = await backend.createSpace('重複テスト名');

    // 両方とも非空にする（パーツ1個ずつ追加）
    const ctxA = await backend.openSpace(idA);
    await ctxA.handle.ready;
    await ctxA.handle.apply([
      { t: 'create', part: createPart({ id: 'pa', spaceId: idA, cubeType: CubeType.buttonOrSwitch, order: 'a', name: 'P-A' }) },
    ]).done;
    ctxA.handle.close();

    const ctxB = await backend.openSpace(idB);
    await ctxB.handle.ready;
    await ctxB.handle.apply([
      { t: 'create', part: createPart({ id: 'pb', spaceId: idB, cubeType: CubeType.delay, order: 'a', name: 'P-B' }) },
    ]).done;
    ctxB.handle.close();

    // Google に切り替え、重複名のクラウドスペースを事前に作成
    await backend.signInWithGoogle('popup');
    await backend.createSpace('重複テスト名');

    const plan: LoginPlan = await backend.planLoginMigration();
    expect(plan.candidates).toHaveLength(2);
    expect(plan.sameName).toEqual([idB]);

    const onCompleted = vi.fn();
    render(
      <LoginMigrationDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        plan={plan}
        onCompleted={onCompleted}
      />,
    );

    expect(screen.getByText('クラウドに同名スペースあり')).toBeInTheDocument();

    // 一括で「すべてコピーを残す」→ その後 1件目だけ「取り込む」へ変更可能
    fireEvent.click(screen.getByRole('button', { name: 'すべてコピーを残す' }));
    const groupA = screen.getByRole('radiogroup', { name: 'ローカル専用回路 の取り込み方法' });
    const importBtnA = Array.from(groupA.querySelectorAll('button')).find((b) => b.textContent?.includes('取り込む'))!;
    fireEvent.click(importBtnA);

    fireEvent.click(screen.getByRole('button', { name: '選択した内容で続行' }));
    await waitFor(() => {
      expect(onCompleted).toHaveBeenCalledTimes(1);
    });
    const result = onCompleted.mock.calls[0]![0];
    expect(result.removedLocal).toEqual([idA]);
    expect(result.keptLocal).toEqual([idB]);
  });

  it('オフライン等で失敗しても端末内データを消さずにエラーを表示する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    await backend.ensurePresetSeed('showcase');
    await backend.signInWithGoogle('popup');
    const plan = await backend.planLoginMigration();

    backend.simulateOfflineMigration = true;
    const onCompleted = vi.fn();
    render(
      <LoginMigrationDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        plan={plan}
        onCompleted={onCompleted}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '選択した内容で続行' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('端末内のデータは削除せず保持しています');
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it('seedMigrationPreviewSample と ensurePresetSeed / openSpace を同時に呼んでもストア読込競合しない', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google', initialRole: 'owner' });
    const [, seedId, ctx] = await Promise.all([
      backend.seedMigrationPreviewSample(),
      backend.ensurePresetSeed('showcase'),
      backend.openSpace('preview-showcase', { createIfMissing: true }),
    ]);
    await ctx.handle.ready;
    expect(seedId).toBe('preview-showcase');
    expect(ctx.handle.state().parts.size).toBe(17);
    ctx.handle.close();

    const plan = await backend.planLoginMigration();
    expect(plan.candidates.length).toBeGreaterThanOrEqual(1);
  });
});
