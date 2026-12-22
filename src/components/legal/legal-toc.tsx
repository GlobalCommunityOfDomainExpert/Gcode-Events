"use client";

import { useEffect, useState } from "react";

// Shared by the GCODE apps (gcode.in, Events, Advisory); keep the copies identical.

/** "On this page" list that marks the section being read. Watching works inside a scrolling <main> too. */
export function LegalToc({
  items,
}: {
  items: { id: string; n: number; title: string }[];
}) {
  const [active, setActive] = useState(items[0]?.id);

  useEffect(() => {
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const first = items.find((i) => seen.get(i.id));
        if (first) setActive(first.id);
      },
      // a section counts once its top passes the upper third of the screen
      { rootMargin: "-15% 0px -60% 0px" },
    );
    for (const i of items) {
      const el = document.getElementById(i.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [items]);

  return (
    <nav aria-label="On this page">
      <p className="mb-3 text-[11.5px] font-semibold tracking-[0.12em] text-[#5a6672] uppercase">
        On this page
      </p>
      <ol className="grid gap-0.5 border-l border-[#1a2f3f1f]">
        {items.map((i) => {
          const on = i.id === active;
          return (
            <li key={i.id}>
              <a
                href={`#${i.id}`}
                aria-current={on ? "location" : undefined}
                className={`-ml-px flex gap-2.5 border-l-2 py-1.5 pr-2 pl-3.5 text-[13.5px] leading-snug transition-colors ${
                  on
                    ? "border-[#c8323c] font-semibold text-[#1b3041]"
                    : "border-transparent text-[#5a6672] hover:border-[#1a2f3f40] hover:text-[#1b3041]"
                }`}
              >
                <span
                  className={`w-5 shrink-0 tabular-nums ${on ? "text-[#c8323c]" : "text-[#5a667299]"}`}
                >
                  {String(i.n).padStart(2, "0")}
                </span>
                {i.title}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
