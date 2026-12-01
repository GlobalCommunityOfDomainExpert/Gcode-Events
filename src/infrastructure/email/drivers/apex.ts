import "server-only";
import { getDatabase } from "@/infrastructure/database";
import type { EmailMessage, Mailer } from "../index";

// Delivers through APEX_MAIL, via GCODE_MAIL_API.send: it sets the GCODE
// workspace, sends from no-reply@gcode.in and pushes the queue. Transport
// only; the package is shared with the other APEX app, so leave it as is.
// Each send commits on its own (autocommit), so the mail is queued even if
// the caller's later work fails.
export function createApexMailer(): Mailer {
  return {
    async send({ to, subject, text, html }: EmailMessage) {
      const db = await getDatabase();
      await db.call(
        "BEGIN gcode_mail_api.send(:to, :subject, :text, :html); END;",
        { to, subject, text, html },
      );
    },
  };
}
