import "server-only";
import { getDatabase } from "@/infrastructure/database";

// WhatsApp sends. Message wording lives in Meta-approved templates, so the
// app only picks a template and fills its parameters. The only transport
// today is GCODE_WHATSAPP_API (shared with the other APEX app: Meta
// credentials, HTTP and media upload stay there); it needs EXECUTE on that
// package. Import from "@/infrastructure/whatsapp" only.

export interface WhatsApp {
  // Template with the event's cover as its header image.
  sendEventUpdate(m: {
    phone: string;
    fullName: string | null;
    message: string;
    eventId: number;
    template: string;
  }): Promise<void>;
  sendSubmissionReceived(m: {
    phone: string;
    fullName: string | null;
    eventTitle: string;
  }): Promise<void>;
}

const apexWhatsApp: WhatsApp = {
  async sendEventUpdate({ phone, fullName, message, eventId, template }) {
    const db = await getDatabase();
    await db.call(
      `BEGIN gcode_whatsapp_api.send_event_update(
         p_phone => :phone, p_full_name => :fullName, p_message => :message,
         p_banner_media_id => gcode_whatsapp_api.get_or_upload_event_media(:eventId),
         p_template_name => :template); END;`,
      { phone, fullName, message, eventId, template },
    );
  },

  async sendSubmissionReceived({ phone, fullName, eventTitle }) {
    const db = await getDatabase();
    await db.call(
      "BEGIN gcode_whatsapp_api.send_submission_received(:phone, :fullName, :eventTitle); END;",
      { phone, fullName, eventTitle },
    );
  },
};

export function getWhatsApp(): WhatsApp {
  return apexWhatsApp;
}
