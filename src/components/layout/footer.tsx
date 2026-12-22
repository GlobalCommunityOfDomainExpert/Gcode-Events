import Link from "next/link";
import { BASE_PATH } from "@/lib/base-path";

// The GCODE footer, shared by GCODE Events and GCODE Advisory: keep the two copies identical. It matches the gcode.in
// site footer (Gcode-landing page, components/layout/Footer.tsx); change them together.
// Colours are the GCODE brand values written out, since the two apps name their tokens differently.

interface FooterLink {
  label: string;
  href: string;
  /** A page of this app (the policies): <Link>, which adds the base path. Every other link is a gcode.in root path. */
  app?: boolean;
}

const EMAIL = "support@gcode.in";
const POLICIES = "https://www.gcode.in/ords/r/gcode2/gcode";

// The GCODE site's own pages, served on the same domain (gcode.in, uat.gcode.in), so root paths reach them.
// gcode.in's home sends signed-in people to Advisory unless the link says ?via= (its other pages always show).
const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Offerings",
    links: [
      { label: "Advisory", href: "/about-advisory" },
      { label: "Events", href: "/about-events" },
      { label: "Solution Architecture", href: "/solution-architecture" },
    ],
  },
  {
    title: "GCODE for",
    links: [
      { label: "Students & Freshers", href: "/for-interns" },
      { label: "Businesses", href: "/for-startups" },
      { label: "Institutions", href: "/for-institutions" },
      { label: "Domain Experts", href: "/for-experts" },
      { label: "Investors", href: "/for-investors" },
    ],
  },
  {
    title: "Platforms",
    links: [
      { label: "GCODE home", href: "/?via=footer" },
      { label: "GCODE Events ↗", href: "/events" },
      { label: "GCODE Advisory ↗", href: "/advisory" },
      { label: "Find an expert", href: "/advisory/directory" },
      { label: "Offer 1:1 sessions", href: "/advisory/sign-up" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Terms & Conditions", href: "/terms-and-conditions", app: true },
      { label: "Privacy Policy", href: "/privacy-policy", app: true },
      { label: "Cancellation & Refunds", href: "/refund-policy", app: true },
      {
        label: "Shipping & Delivery",
        href: `${POLICIES}/shipping-and-delivery-policy`,
      },
    ],
  },
];

const LINK =
  "text-[14px] text-white/70 transition-colors duration-200 hover:text-white";

export function Footer({ className = "mt-20" }: { className?: string }) {
  return (
    <footer
      className={`shrink-0 overflow-hidden bg-[#0f1d29] text-white/70 ${className}`}
    >
      <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-7">
        <div className="grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.6fr_repeat(4,1fr)]">
          <div className="sm:col-span-full lg:col-span-1">
            <span className="mb-[18px] inline-block rounded-xl bg-white px-2.5 py-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo; next/image adds nothing here */}
              <img
                className="h-9 w-auto"
                src={`${BASE_PATH}/gcode-logo.png`}
                alt="GCODE"
                width={111}
                height={48}
              />
            </span>
            <p className="max-w-[320px] text-[14px] leading-relaxed">
              A global community where domain experts, businesses, students,
              institutions and investors connect, collaborate and contribute.
            </p>
            <address className="mt-3.5 text-[13.5px] leading-[1.6] not-italic">
              1st Floor, SPD Plaza, Koramangala,
              <br />
              Bengaluru South, Karnataka 560034, India
            </address>
            <a
              href={`mailto:${EMAIL}`}
              className="mt-2.5 inline-block border-b border-[#c8323c] text-[14px] font-semibold text-white"
            >
              {EMAIL}
            </a>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title} className="grid content-start gap-[11px]">
              <p className="mb-1 text-[14px] font-semibold text-white">
                {col.title}
              </p>
              {col.links.map((l) =>
                l.app ? (
                  <Link key={l.label} href={l.href} className={LINK}>
                    {l.label}
                  </Link>
                ) : (
                  <a key={l.label} href={l.href} className={LINK}>
                    {l.label}
                  </a>
                ),
              )}
            </div>
          ))}
        </div>
        <p
          aria-hidden="true"
          className="mt-2 -mb-1.5 text-center text-[clamp(56px,13.5vw,196px)] leading-[.85] font-extrabold tracking-[-0.05em] whitespace-nowrap text-transparent select-none [-webkit-text-stroke:1px_rgba(255,255,255,.08)]"
        >
          POWER IT UP
        </p>
        <div className="border-t border-white/10 pt-[22px] pb-7 text-[13px]">
          © {new Date().getFullYear()} GCODE – Global Community of Domain
          Experts. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
