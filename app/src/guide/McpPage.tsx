import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';
import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { McpContent } from './McpContent';

export function McpPage() {
  return <ReferencePageShell current="mcp/" sidebarLabel="目次" sidebar={<ReferenceSidebarNav label="目次" trackSections links={[
    { href: '#connect', label: '接続する' },
    { href: '#examples', label: 'AI に頼めること' },
    { href: '#deletion', label: '削除を承認する' },
  ]} />}>
    <PageTelemetry page="help" />
    <ReferencePageMain heading="AI との連携（MCP）">
      <div className="reference-prose space-y-5"><McpContent /></div>
    </ReferencePageMain>
  </ReferencePageShell>;
}
