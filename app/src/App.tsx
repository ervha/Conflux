import { PanelLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useShellStore } from '@/stores/useShellStore';
import { SHELL } from '@/theme/dimensions';

/** 画面の外枠だけ。中身は段階4以降で入れる。 */
export function App() {
  const sidebarOpen = useShellStore((s) => s.sidebarOpen);
  const toggleSidebar = useShellStore((s) => s.toggleSidebar);

  return (
    <div className="flex h-dvh flex-col">
      <header
        className="flex shrink-0 items-center gap-2 border-b px-4"
        style={{ height: SHELL.headerHeight }}
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label={sidebarOpen ? 'サイドバーを閉じる' : 'サイドバーを開く'}
          aria-expanded={sidebarOpen}
          aria-controls="sidebar"
          onClick={toggleSidebar}
        >
          <PanelLeft />
        </Button>
        <h1 className="text-base font-semibold">Connect</h1>
      </header>
      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <aside
            id="sidebar"
            aria-label="サイドバー"
            className="shrink-0 border-r bg-muted/40"
            style={{ width: SHELL.sidebarWidth }}
          />
        )}
        <main className="flex min-w-0 flex-1 items-center justify-center p-6">
          <Card className="w-full max-w-sm">
            <CardHeader>
              <CardTitle>まだ何もありません</CardTitle>
              <CardDescription>新しいアプリの土台です。画面は今後の段階で追加します。</CardDescription>
            </CardHeader>
          </Card>
        </main>
      </div>
    </div>
  );
}
