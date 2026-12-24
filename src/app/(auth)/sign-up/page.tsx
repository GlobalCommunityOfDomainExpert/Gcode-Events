import type { Metadata } from "next";
import { Suspense } from "react";
import { ToSharedAuth } from "../_components/to-shared-auth";

export const metadata: Metadata = { title: "Create account · GCODE", robots: { index: false } };

/** Forwards to gcode.in's sign-up page; see to-shared-auth.tsx. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <ToSharedAuth page="sign-up" />
    </Suspense>
  );
}
