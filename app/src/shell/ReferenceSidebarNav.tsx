import { useEffect, useState, type ComponentProps } from 'react';
import { SidebarLinkList, type SidebarLink } from './SidebarLinkList';

export function ReferenceSidebarNav({ label, links, trackSections = false, ...props }: Omit<ComponentProps<typeof SidebarLinkList>, 'activeSection'> & {
  label: string;
  trackSections?: boolean;
}) {
  const [activeSection, setActiveSection] = useState<SidebarLink>();

  useEffect(() => {
    if (!trackSections) return;

    const linksByTarget = new Map<HTMLElement, SidebarLink>();
    function collectTargets(items: readonly SidebarLink[]) {
      for (const link of items) {
        const target = link.href.startsWith('#') && document.getElementById(link.href.slice(1));
        if (target) linksByTarget.set(target, link);
        if (link.children) collectTargets(link.children);
      }
    }
    // A category and its first result can share a target. Prefer the nested link.
    collectTargets(links);
    const targets = [...linksByTarget.keys()].sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    );

    let frame = 0;
    function update() {
      const viewport = document.documentElement;
      const atBottom = window.scrollY > 0 && viewport.scrollHeight - window.innerHeight - window.scrollY <= 1;
      const active = atBottom
        ? targets.at(-1)
        : targets.findLast((target) => target.getBoundingClientRect().top <= window.innerHeight / 3);
      const target = active ?? targets[0];
      setActiveSection(target && linksByTarget.get(target));
    }

    function scheduleUpdate() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }

    const resize = new ResizeObserver(scheduleUpdate);
    resize.observe(document.body);
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    scheduleUpdate();

    return () => {
      resize.disconnect();
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      cancelAnimationFrame(frame);
    };
  }, [links, trackSections]);

  return (
    <nav aria-label={label} className="text-sm">
      <SidebarLinkList {...props} links={links} activeSection={trackSections ? activeSection : undefined} />
    </nav>
  );
}
