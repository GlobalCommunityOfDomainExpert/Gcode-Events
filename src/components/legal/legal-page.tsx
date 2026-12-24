import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import {
  getLegalDoc,
  LEGAL_EMAIL,
  LEGAL_OPERATOR,
  LEGAL_SLUGS,
  readingMinutes,
  sectionId,
  type LegalBrand,
  type LegalSlug,
} from "./legal-content";
import { LegalToc } from "./legal-toc";

// Shared by the GCODE apps (gcode.in, Events, Advisory); keep the copies identical.
// Colours are the GCODE brand values written out, since each app names its tokens differently.

const LINK_PATTERN = /\[([^\]]+)\]\(([^)]+)\)/g;
const LINK =
  "font-medium text-[#c8323c] underline decoration-[#c8323c55] underline-offset-[3px] hover:decoration-[#c8323c]";

/** Text with [label](href) links. Root paths are pages of this app, so they go through <Link> (which adds the base path). */
function RichText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const m of text.matchAll(LINK_PATTERN)) {
    const [full, label, href] = m;
    if (m.index > cursor) parts.push(text.slice(cursor, m.index));
    parts.push(
      /^(https?:|mailto:)/.test(href) ? (
        <a key={m.index} href={href} className={LINK}>
          {label}
        </a>
      ) : (
        <Link key={m.index} href={href} className={LINK}>
          {label}
        </Link>
      ),
    );
    cursor = m.index + full.length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.map((p, i) => <Fragment key={i}>{p}</Fragment>);
}

function Bullets({ items }: { items: string[] }) {
  // long lists read better in two columns on wide screens
  const cols = items.length > 5 ? "sm:grid-cols-2" : "";
  return (
    <ul className={`grid gap-x-6 gap-y-2 ${cols}`}>
      {items.map((item) => (
        <li
          key={item}
          className="flex gap-2.5 text-[15px] leading-relaxed text-[#3d4a57]"
        >
          <svg
            className="mt-[5px] size-4 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="11" fill="#c8323c14" />
            <path
              d="M7.5 12.5l3 3 6-6.5"
              stroke="#c8323c"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>
            <RichText text={item} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface LegalPageProps extends LegalBrand {
  slug: LegalSlug;
  className?: string;
}

/** A GCODE policy page: dark header with the document tabs, a sticky contents list and numbered sections. */
export function LegalPage({
  slug,
  brand,
  site,
  className = "",
}: LegalPageProps) {
  const doc = getLegalDoc(slug, { brand, site });
  const intro = doc.sections[0]?.title ? undefined : doc.sections[0];
  const numbered = doc.sections
    .slice(intro ? 1 : 0)
    .map((s, i) => ({ ...s, n: i + 1, id: sectionId(i + 1) }));
  const minutes = readingMinutes(doc);

  return (
    <div className={`text-[#16212d] ${className}`}>
      {/* Header */}
      <header className="relative isolate overflow-hidden rounded-[24px] bg-[#0f1d29] px-6 pt-10 pb-6 text-white sm:px-10 sm:pt-14">
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[radial-gradient(60%_80%_at_85%_0%,#2c4a63_0%,transparent_70%),radial-gradient(40%_60%_at_0%_100%,#c8323c33_0%,transparent_70%)]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [mask-image:linear-gradient(180deg,#000,transparent_85%)] [background-size:32px_32px] opacity-[0.07]"
        />
        <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[12px] font-semibold tracking-[0.12em] text-white/80 uppercase">
          <span className="size-1.5 rounded-full bg-[#c8323c]" />
          Legal · {brand}
        </p>
        <h1 className="font-display mt-5 max-w-[760px] text-[clamp(32px,5vw,54px)] leading-[1.05] font-extrabold tracking-[-0.03em] text-white">
          {doc.title}
        </h1>
        <p className="mt-4 max-w-[620px] text-[16px] leading-relaxed text-white/70 sm:text-[17px]">
          {doc.summary}
        </p>
        <dl className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] text-white/65">
          <div className="flex gap-1.5">
            <dt>Last updated</dt>
            <dd className="font-semibold text-white">{doc.lastUpdated}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt>Reading time</dt>
            <dd className="font-semibold text-white">{minutes} min</dd>
          </div>
          <div className="flex gap-1.5">
            <dt>Sections</dt>
            <dd className="font-semibold text-white">{numbered.length}</dd>
          </div>
        </dl>

        {/* Document tabs */}
        <nav
          aria-label="Legal documents"
          className="-mx-2 mt-9 flex [scrollbar-width:none] gap-1 overflow-x-auto pb-1"
        >
          {LEGAL_SLUGS.map((s) => {
            const on = s === slug;
            return (
              <Link
                key={s}
                href={`/${s}`}
                aria-current={on ? "page" : undefined}
                className={`shrink-0 rounded-full px-4 py-2 text-[14px] font-semibold whitespace-nowrap transition-colors ${
                  on
                    ? "bg-white text-[#0f1d29]"
                    : "text-white/70 hover:bg-white/10 hover:text-white"
                }`}
              >
                {getLegalDoc(s, { brand, site }).label}
              </Link>
            );
          })}
        </nav>
      </header>

      <div className="mt-10 grid gap-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14">
        <aside className="hidden lg:block">
          <div className="sticky top-24">
            <LegalToc
              items={numbered.map(({ id, n, title }) => ({
                id,
                n,
                title: title ?? "",
              }))}
            />
          </div>
        </aside>

        <article className="min-w-0">
          {intro && (
            <div className="mb-8 rounded-[18px] border border-[#c8323c26] bg-[linear-gradient(135deg,#c8323c0d,#ffffff_60%)] p-6 sm:p-7">
              <div className="grid gap-3 text-[16px] leading-relaxed text-[#2a3744] sm:text-[17px]">
                {intro.blocks.map((b, i) =>
                  Array.isArray(b) ? (
                    <Bullets key={i} items={b} />
                  ) : (
                    <p key={i}>
                      <RichText text={b} />
                    </p>
                  ),
                )}
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-[18px] border border-[#1a2f3f17] bg-white shadow-[0_1px_2px_#1a2f3f0a,0_12px_32px_-16px_#1a2f3f26]">
            {numbered.map((s) => (
              <section
                key={s.id}
                id={s.id}
                aria-labelledby={`${s.id}-title`}
                className="scroll-mt-24 border-b border-[#1a2f3f12] px-6 py-7 last:border-b-0 sm:grid sm:grid-cols-[52px_1fr] sm:gap-4 sm:px-8"
              >
                <span
                  aria-hidden="true"
                  className="mb-3 inline-flex size-10 items-center justify-center rounded-[12px] bg-[#1b3041] text-[14px] font-bold text-white tabular-nums sm:mb-0"
                >
                  {String(s.n).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <h2
                    id={`${s.id}-title`}
                    className="font-display text-[20px] leading-tight font-bold tracking-[-0.02em] text-[#1b3041] sm:text-[22px]"
                  >
                    <a href={`#${s.id}`} className="group">
                      <span className="sr-only">{s.n}. </span>
                      {s.title}
                      <span
                        className="ml-2 text-[#c8323c] opacity-0 transition-opacity group-hover:opacity-100"
                        aria-hidden="true"
                      >
                        #
                      </span>
                    </a>
                  </h2>
                  <div className="mt-3 grid gap-3">
                    {s.blocks.map((b, i) =>
                      Array.isArray(b) ? (
                        <Bullets key={i} items={b} />
                      ) : (
                        <p
                          key={i}
                          className="text-[15px] leading-relaxed text-[#3d4a57]"
                        >
                          <RichText text={b} />
                        </p>
                      ),
                    )}
                  </div>
                </div>
              </section>
            ))}
          </div>

          {/* Help + the other documents */}
          <div className="mt-8 grid gap-4 md:grid-cols-[1.3fr_1fr]">
            <div className="rounded-[18px] bg-[#1b3041] p-6 text-white sm:p-7">
              <p className="font-display text-[20px] font-bold tracking-[-0.02em] text-white">
                Questions about this policy?
              </p>
              <p className="mt-2 text-[14.5px] leading-relaxed text-white/70">
                Write to us and include any event name or transaction ID that
                applies. We reply Monday–Friday, 10:00 AM–6:00 PM IST.
              </p>
              <a
                href={`mailto:${LEGAL_EMAIL}?subject=${encodeURIComponent(`${doc.title} – ${brand}`)}`}
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#c8323c] px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#a9272f]"
              >
                {LEGAL_EMAIL}
                <span aria-hidden="true">→</span>
              </a>
            </div>
            <div className="grid gap-3">
              {LEGAL_SLUGS.filter((s) => s !== slug).map((s) => {
                const other = getLegalDoc(s, { brand, site });
                return (
                  <Link
                    key={s}
                    href={`/${s}`}
                    className="group flex items-center justify-between gap-4 rounded-[18px] border border-[#1a2f3f17] bg-white p-5 transition-[border-color,box-shadow] hover:border-[#1a2f3f33] hover:shadow-[0_12px_28px_-18px_#1a2f3f40]"
                  >
                    <span>
                      <span className="block text-[15px] font-semibold text-[#1b3041]">
                        {other.title}
                      </span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-[#5a6672]">
                        {other.summary}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[#c8323c] transition-transform group-hover:translate-x-1"
                    >
                      →
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>

          <p className="mt-6 text-[13px] text-[#5a6672]">
            {brand} is operated by {LEGAL_OPERATOR}, 1st Floor, SPD Plaza,
            Koramangala, Bengaluru South, Karnataka 560034, India.
          </p>
        </article>
      </div>
    </div>
  );
}
