import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Refund & Cancellation Policy – GCODE Events",
  description:
    "Refund and cancellation terms for registrations and payments made through GCODE Events.",
};

export default function Page() {
  return (
    <LegalPage
      slug="refund-policy"
      brand="GCODE Events"
      site="https://events.gcode.in"
      className="pt-6"
    />
  );
}
