import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Terms & Conditions – GCODE Events",
  description:
    "The terms that apply when you use GCODE Events, register for an event or purchase a ticket.",
};

export default function Page() {
  return (
    <LegalPage
      slug="terms-and-conditions"
      brand="GCODE Events"
      site="https://events.gcode.in"
      className="pt-6"
    />
  );
}
