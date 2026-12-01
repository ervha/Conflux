export function SiteFooter() {
  return <footer className="flex flex-wrap justify-center gap-x-6 gap-y-2 border-t border-border px-4 py-3 text-sm text-muted-foreground">
    <a className="underline underline-offset-2" href={import.meta.env.BASE_URL + 'privacy/'}>プライバシーポリシー</a>
    <a className="underline underline-offset-2" href={import.meta.env.BASE_URL + 'terms/'}>利用規約</a>
  </footer>;
}
