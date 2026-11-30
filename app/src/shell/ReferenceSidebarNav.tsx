import { useEffect, useState, type ComponentProps } from 'react';
import { SidebarLinkList } from './SidebarLinkList';

export function ReferenceSidebarNav({ label, links, trackSections = false, ...props }: ComponentProps<typeof SidebarLinkList> & {
  label: string;
  trackSections?: boolean;
}) {
  const [activeHref, setActiveHref] = useState<string>();

  useEffect(() => {
    if (!trackSections) return;

    const targets = links.flatMap(({ href }) => {
      const heading = href.startsWith('#') && document.getElementById(href.slice(1));
      return heading ? [{ href, heading }] : [];
    });

    let frame = 0;
    function update() {
      const viewport = document.documentElement;
      const atBottom = window.scrollY > 0 && viewport.scrollHeight - window.innerHeight - window.scrollY <= 1;
      const active = atBottom
        ? targets.at(-1)
        : targets.findLast(({ heading }) => heading.getBoundingClientRect().top <= window.innerHeight / 3);
      setActiveHref((active ?? targets[0])?.href);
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
    <nav aria-label={label} className="reference-nav text-sm">
      <SidebarLinkList
        {...props}
        links={trackSections ? links.map((link) => ({
          ...link,
          current: link.href === activeHref ? 'location' : undefined,
        })) : links}
      />
    </nav>
  );
}
