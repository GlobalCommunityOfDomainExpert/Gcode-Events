import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy – GCODE Events",
  description: "How GCODE Events collects, uses and protects your information.",
};

export default function Page() {
  return (
    <LegalPage
      slug="privacy-policy"
      brand="GCODE Events"
      site="https://events.gcode.in"
      className="pt-6"
    />
  );
}
