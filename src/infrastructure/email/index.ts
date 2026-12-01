import "server-only";

// Entry point for sending email. Import from "@/infrastructure/email" only —
// never from ./drivers/* — so the transport stays swappable. Messages arrive
// fully rendered (templates live in src/server/email); a driver only
// delivers them.

export interface EmailMessage {
  to: string;
  subject: string;
  // Plain-text alternative for clients that don't render HTML.
  text: string;
  html: string;
}

export interface Mailer {
  send(message: EmailMessage): Promise<void>;
}

type MailDriver = "apex";

const SUPPORTED_DRIVERS: readonly MailDriver[] = ["apex"];

async function createMailer(driver: MailDriver): Promise<Mailer> {
  switch (driver) {
    case "apex": {
      const { createApexMailer } = await import("./drivers/apex");
      return createApexMailer();
    }
  }
}

let mailer: Promise<Mailer> | undefined;

// MAIL_DRIVER picks the transport. Defaults to apex (APEX_MAIL through the
// database), which is what the rest of GCODE sends with.
export function getMailer(): Promise<Mailer> {
  if (!mailer) {
    const driver = (process.env.MAIL_DRIVER ?? "apex") as MailDriver;
    if (!SUPPORTED_DRIVERS.includes(driver)) {
      throw new Error(
        `Unsupported MAIL_DRIVER "${driver}". Expected one of: ${SUPPORTED_DRIVERS.join(", ")}`,
      );
    }
    mailer = createMailer(driver).catch((err) => {
      mailer = undefined;
      throw err;
    });
  }
  return mailer;
}
