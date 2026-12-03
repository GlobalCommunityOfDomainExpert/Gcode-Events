import Image from "next/image";
import Link from "next/link";
import {
  GitHubIcon,
  InstagramIcon,
  LinkedInIcon,
  XIcon as TwitterIcon,
} from "@/components/molecules/social-icon";
import { withBasePath } from "@/lib/base-path";

const socialLinks = [
  { label: "Twitter / X", href: "#", icon: TwitterIcon },
  { label: "LinkedIn", href: "#", icon: LinkedInIcon },
  { label: "Instagram", href: "#", icon: InstagramIcon },
  { label: "GitHub", href: "#", icon: GitHubIcon },
];

interface FooterLink {
  label: string;
  href: string;
  /** A page of gcode.in (or Advisory) rather than of this app: a plain link, since <Link> would put /events in front. */
  site?: boolean;
}

const LINK_CLASS = "text-small text-text-secondary hover:text-text-primary";

// The GCODE site's own pages, served on the same domain (gcode.in, uat.gcode.in), so root paths reach them.
// ?via=footer tells gcode.in this was a choice to browse it: otherwise it sends signed-in people to Advisory.
const EXPLORE: FooterLink[] = [
  { label: "All events", href: "/" },
  { label: "GCODE home", href: "/?via=footer", site: true },
  { label: "GCODE Advisory", href: "/advisory", site: true },
  {
    label: "Solution Architecture",
    href: "/solution-architecture?via=footer",
    site: true,
  },
  { label: "About Events", href: "/about-events?via=footer", site: true },
];
const AUDIENCES: FooterLink[] = [
  { label: "Startups & MSMEs", href: "/for-startups?via=footer", site: true },
  { label: "Institutions", href: "/for-institutions?via=footer", site: true },
  { label: "Domain Experts", href: "/for-experts?via=footer", site: true },
  { label: "Interns & Freshers", href: "/for-interns?via=footer", site: true },
  { label: "Partners", href: "/for-partners?via=footer", site: true },
  { label: "Investors", href: "/for-investors?via=footer", site: true },
];

function FooterLinkGroup({
  title,
  links,
}: {
  title: string;
  links: FooterLink[];
}) {
  return (
    <div>
      <p className="text-small text-text-secondary mb-2 font-semibold tracking-wide uppercase">
        {title}
      </p>
      <ul className="space-y-1">
        {links.map((link) => (
          <li key={link.label}>
            {link.site ? (
              <a href={link.href} className={LINK_CLASS}>
                {link.label}
              </a>
            ) : (
              <Link href={link.href} className={LINK_CLASS}>
                {link.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="border-border-light bg-surface-light mt-20 border-t">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-8 sm:flex-row sm:justify-between">
          <div className="max-w-xs space-y-3">
            <Image
              src={withBasePath("/gcode-logo-black.png")}
              width={120}
              height={24}
              alt="GCODE"
              className="object-contain"
            />
            <p className="text-small text-text-secondary">
              Connecting the GCODE community through events, mentoring, and
              shared problem-solving.
            </p>
            <div className="flex gap-3">
              {socialLinks.map((social) => (
                <a
                  key={social.label}
                  href={social.href}
                  aria-label={social.label}
                  className="border-border-light bg-bg-light text-text-secondary hover:text-text-primary hover:border-border-hover flex size-8 items-center justify-center rounded-full border transition-colors"
                >
                  <social.icon className="size-4" />
                </a>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-8 sm:gap-16">
            <FooterLinkGroup title="Explore GCODE" links={EXPLORE} />
            <FooterLinkGroup title="GCODE for" links={AUDIENCES} />
            <FooterLinkGroup
              title="Company"
              links={[
                { label: "About Us", href: "/about-us" },
                { label: "Contact Us", href: "/contact-us" },
              ]}
            />
            <FooterLinkGroup
              title="Legal"
              links={[
                { label: "Terms & Conditions", href: "/terms-and-conditions" },
                { label: "Privacy Policy", href: "/privacy-policy" },
                { label: "Refund Policy", href: "/refund-policy" },
              ]}
            />
          </div>
        </div>
      </div>

      <div className="border-border-light border-t px-4 py-4 sm:px-6 lg:px-8">
        <p className="text-small text-text-secondary text-center">
          © {new Date().getFullYear()} GCODE. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
