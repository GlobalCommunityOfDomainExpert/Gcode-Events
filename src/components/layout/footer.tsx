import Link from "next/link";
import { BASE_PATH } from "@/lib/base-path";

// The GCODE footer, shared by GCODE Events and GCODE Advisory: keep the two copies identical. Its links match the gcode.in
// site footer (Gcode-landing page, components/layout/Footer.tsx); change them together.
// Light, like the apps' earlier footer; colours are the GCODE brand values written out, since the two apps name their
// tokens differently.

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
  "text-[14px] text-[#5a6672] transition-colors duration-200 hover:text-[#16212d]";

export function Footer({ className = "mt-20" }: { className?: string }) {
  return (
    <footer
      className={`shrink-0 border-t border-[#1a2f3f17] bg-white text-[#5a6672] ${className}`}
    >
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-[1.6fr_repeat(4,1fr)]">
          <div className="sm:col-span-full lg:col-span-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo; next/image adds nothing here */}
            <img
              className="mb-4 h-7 w-auto"
              src={`${BASE_PATH}/gcode-logo-black.png`}
              alt="GCODE"
              width={120}
              height={24}
            />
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
              className="mt-2.5 inline-block border-b border-[#c8323c] text-[14px] font-semibold text-[#1b3041]"
            >
              {EMAIL}
            </a>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title} className="grid content-start gap-[11px]">
              <p className="mb-1 text-[13px] font-semibold tracking-wide text-[#1b3041] uppercase">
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
      </div>
      <div className="border-t border-[#1a2f3f17] px-4 py-4 sm:px-6 lg:px-8">
        <p className="text-center text-[13px]">
          © {new Date().getFullYear()} GCODE – Global Community of Domain
          Experts. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
