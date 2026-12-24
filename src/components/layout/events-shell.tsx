"use client";

import { ReactNode, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AppShell } from "./app-shell";
import { Navbar, NavLink } from "./navbar";
import { Sidebar, SidebarLink } from "./sidebar";
import {
  CalendarCheck,
  CalendarPlus,
  LayoutDashboard,
  LayoutGrid,
  MessageSquarePlus,
  MonitorPlay,
  PencilLine,
  Receipt,
  Settings,
  ShieldCheck,
  Tag,
  Ticket,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import { Icon } from "@/components/atoms";
import { OrganizerNavEvent, useOrganizerNav } from "@/hooks/use-organizer-nav";
import { useManagedEvents } from "@/hooks/use-managed-events";
import { useSidebarOpen } from "@/hooks/use-sidebar-open";
import {
  FeedbackDialog,
  ProfileMenu,
  ProfileMenuUser,
} from "@/components/molecules";
import { isAdmin, Session } from "@/lib/auth/session";
import { signOut } from "@/lib/api/auth";
import { initials } from "@/lib/auth/format";

// "My Events": admins and event organizers get a menu (Attending/Organizing);
// everyone else signed in gets a plain link to the events they're attending.
function buildEventsNavLinks(
  session: Session | null,
  canOrganize: boolean,
): NavLink[] {
  const base: NavLink[] = [
    // Advisory is GCODE's home app; same domain, so a root path (a plain link: see NavLink.site).
    { label: "Home", href: "/advisory", site: true },
    { label: "Events", href: "/" },
  ];
  if (!session) return base;
  if (!canOrganize)
    return [...base, { label: "My Events", href: "/my-events" }];
  return [
    ...base,
    {
      label: "My Events",
      children: [
        { label: "Attending", href: "/my-events" },
        { label: "Organizing", href: "/my-organized-events" },
      ],
    },
  ];
}

const ORGANIZER_ROOT = "/my-organized-events";

// Organizer area gets the sidebar, except the focused create/edit flows.
function organizerRoute(pathname: string): { show: boolean; eventId?: string } {
  if (!pathname.startsWith(ORGANIZER_ROOT)) return { show: false };
  const rest = pathname.slice(ORGANIZER_ROOT.length).split("/").filter(Boolean);
  if (rest[0] === "new") return { show: false };
  if (rest[1] === "edit") return { show: false };
  return { show: true, eventId: rest[0] };
}

function buildOrganizerLinks(
  eventId: string | undefined,
  nav: OrganizerNavEvent | null,
  canHost: boolean,
): SidebarLink[] {
  const top: SidebarLink[] = [
    {
      label: "Your events",
      href: ORGANIZER_ROOT,
      icon: LayoutGrid,
      groupLabel: "Organizing",
    },
    ...(canHost
      ? [
          {
            label: "Host an event",
            href: `${ORGANIZER_ROOT}/new`,
            icon: CalendarPlus,
          },
        ]
      : []),
  ];
  const account: SidebarLink[] = [
    {
      label: "Attending",
      href: "/my-events",
      icon: Ticket,
      groupLabel: "Account",
    },
    { label: "Browse events", href: "/", icon: CalendarCheck },
  ];
  // Only show an event's sections while its own page is open, so a stale
  // value from the previous event never leaks another event's links.
  if (!eventId || !nav || nav.id !== eventId) return [...top, ...account];

  const base = `${ORGANIZER_ROOT}/${eventId}`;
  // Sections follow the event type: judging for competitive formats, money
  // tools only when something is paid.
  const tools = nav.tools ?? {
    judging: nav.showRounds,
    rounds: nav.showRounds,
    money: true,
    checkIn: false,
    liveRoom: false,
  };
  const event: SidebarLink[] = [
    {
      label: "Overview",
      href: base,
      icon: LayoutDashboard,
      groupLabel: "This event",
    },
    { label: "Edit details", href: `${base}/edit`, icon: PencilLine },
    {
      label: "Attendees",
      href: `${base}/attendees`,
      icon: Users,
      groupLabel: "People",
      badge: String(nav.attendeeCount),
    },
    {
      label: tools.judging ? "Judges & panelists" : "Panelists",
      href: `${base}/panelists`,
      icon: UserCheck,
    },
    ...(tools.rounds
      ? ([
          {
            label: "Rounds & judging",
            href: `${base}/rounds`,
            icon: Trophy,
            groupLabel: "Run the event",
            badge: nav.roundsCount ? String(nav.roundsCount) : undefined,
          },
        ] as SidebarLink[])
      : []),
    ...(tools.liveRoom
      ? ([
          {
            label: "Live room",
            href: `${base}/webinar`,
            icon: MonitorPlay,
            ...(tools.rounds ? {} : { groupLabel: "Run the event" }),
          },
        ] as SidebarLink[])
      : []),
    ...(tools.money
      ? ([
          {
            label: "UPI claims",
            href: `${base}/upi-claims`,
            icon: Receipt,
            groupLabel: "Money",
            badge:
              nav.pendingClaims > 0 ? String(nav.pendingClaims) : undefined,
          },
          { label: "Coupons", href: `${base}/coupons`, icon: Tag },
        ] as SidebarLink[])
      : []),
    {
      label: "Team & access",
      href: `${base}/team`,
      icon: ShieldCheck,
      groupLabel: "Manage",
    },
    {
      label: "Settings",
      href: `${base}/settings`,
      icon: Settings,
    },
  ];
  return [
    {
      label: "All events",
      href: ORGANIZER_ROOT,
      icon: LayoutGrid,
      groupLabel: "Organizing",
    },
    ...event,
    ...account,
  ];
}

export interface EventsShellProps {
  session: Session | null;
  children: ReactNode;
}

export function EventsShell({ session, children }: EventsShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const access = useManagedEvents(session);
  const links = buildEventsNavLinks(session, access.canOrganize);
  const [sidebarOpen, toggleSidebar] = useSidebarOpen();
  const organizerNav = useOrganizerNav();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const transparent = pathname === "/";

  if (!session) {
    return (
      <AppShell
        navbar={
          <Navbar
            links={links}
            ctaLabel="Register"
            onCtaClick={() => router.push("/sign-up")}
            secondaryCtaLabel="Sign In"
            onSecondaryCtaClick={() => router.push("/sign-in")}
            transparent={transparent}
            mobileFooter={
              <div className="flex gap-3 p-3">
                <Link
                  href="/sign-in"
                  className="text-body text-primary font-medium"
                >
                  Sign In
                </Link>
                <Link
                  href="/sign-up"
                  className="text-body text-primary font-medium"
                >
                  Register
                </Link>
              </div>
            }
          />
        }
        sidebar={null}
      >
        <div className={transparent ? "" : "mt-10"}>{children}</div>
      </AppShell>
    );
  }

  const user: ProfileMenuUser = {
    name: session.fullName,
    role: session.roleName,
    avatarInitials: initials(session.fullName),
  };

  async function handleLogout() {
    await signOut();
    router.push("/sign-in");
  }

  const route = organizerRoute(pathname);
  const showSidebar = route.show && access.canOrganize;
  const sidebarLinks = showSidebar
    ? buildOrganizerLinks(route.eventId, organizerNav, access.isAdmin)
    : [];

  return (
    <AppShell
      sidebarCompact={!sidebarOpen}
      sidebar={
        showSidebar ? (
          <Sidebar variant="bare" links={sidebarLinks} compact={!sidebarOpen} />
        ) : undefined
      }
      navbar={
        <Navbar
          links={links}
          hasUnreadNotifications
          sidebarToggle={
            showSidebar
              ? { open: sidebarOpen, onToggle: toggleSidebar }
              : undefined
          }
          transparent={transparent}
          accountMenu={
            <div className="flex items-center gap-4">
              {isAdmin(session) && (
                <Link
                  href="/my-organized-events/new"
                  className="text-body focus-visible:ring-offset-primary font-medium whitespace-nowrap text-white/90 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  + Host Event
                </Link>
              )}
              <ProfileMenu
                variant="navbar"
                user={user}
                onFeedback={() => setFeedbackOpen(true)}
                onLogout={handleLogout}
              />
            </div>
          }
          mobileFooter={
            <div className="space-y-3 p-3">
              {showSidebar && <Sidebar variant="bare" links={sidebarLinks} />}
              {isAdmin(session) && (
                <Link
                  href="/my-organized-events/new"
                  className="text-body text-primary block font-medium"
                >
                  + Host Event
                </Link>
              )}
              <ProfileMenu
                variant="sidebar"
                user={user}
                onFeedback={() => setFeedbackOpen(true)}
                onLogout={handleLogout}
              />
            </div>
          }
        />
      }
    >
      <div className={transparent ? "" : "mt-10"}>{children}</div>
      <button
        type="button"
        onClick={() => setFeedbackOpen(true)}
        className="bg-surface-light text-small text-text-primary border-border-light hover:bg-bg-light focus-visible:ring-primary fixed bottom-4 left-4 z-30 flex items-center gap-2 rounded-full border px-4 py-2 font-medium shadow-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <Icon icon={MessageSquarePlus} size="sm" className="text-secondary" />
        Send feedback
      </button>
      <FeedbackDialog
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
    </AppShell>
  );
}
