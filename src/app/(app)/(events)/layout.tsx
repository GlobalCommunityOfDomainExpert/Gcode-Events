"use client";

import { ReactNode, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { EventsShell } from "@/components/layout";
import { useManagedEvents } from "@/hooks/use-managed-events";
import { useSession } from "@/hooks/use-session";
import {
  getCategories,
  getEventTypes,
  getModes,
  getStatuses,
} from "@/lib/api/lookups";

export default function EventsAppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useSession();

  const access = useManagedEvents(session);
  // Organizer area: admins everywhere; others only on events they organize or
  // co-organize, and never on "new".
  const [, area, eventId] = pathname.split("/");
  const blocked =
    !!session &&
    area === "my-organized-events" &&
    !access.isAdmin &&
    !access.loading &&
    !access.failed &&
    (eventId ? !access.manages(eventId) : !access.canOrganize);

  useEffect(() => {
    if (blocked) router.replace("/my-events");
  }, [blocked, router]);

  useEffect(() => {
    // Warm the lookup-table caches immediately so components that need
    // them later (e.g. the event wizard's type step) get a cache hit.
    getEventTypes();
    getStatuses();
    getModes();
    getCategories();
  }, []);

  return <EventsShell session={session}>{children}</EventsShell>;
}
