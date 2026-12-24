import type { Metadata } from "next";
import { Suspense } from "react";
import { ToSharedAuth } from "../_components/to-shared-auth";

export const metadata: Metadata = { title: "Sign in · GCODE", robots: { index: false } };

/** Forwards to gcode.in's sign-in page; see to-shared-auth.tsx. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <ToSharedAuth page="sign-in" />
    </Suspense>
  );
}
