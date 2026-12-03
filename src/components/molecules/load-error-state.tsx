"use client";

import { CloudOff, Compass, type LucideIcon } from "lucide-react";
import { Button } from "@/components/atoms";
import { NotFoundState, type NotFoundStateProps } from "./not-found-state";

// What a page shows when it couldn't get its record: the "not found" screen it
// passes in only if the server said so, otherwise "couldn't load" and a retry.
export function LoadErrorState({
  missing,
  icon = Compass as LucideIcon,
  ...notFound
}: NotFoundStateProps & { missing: boolean }) {
  if (missing) return <NotFoundState icon={icon} {...notFound} />;
  return (
    <NotFoundState
      {...notFound}
      icon={CloudOff}
      title="Couldn't load this page"
      description="The server didn't respond properly. Check your connection and try again."
      extra={
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Try again
        </Button>
      }
    />
  );
}
