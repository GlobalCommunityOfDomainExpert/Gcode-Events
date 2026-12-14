import "server-only";
import * as cashfree from "./cashfree.service";

// Payments go through Node only: cashfree.service.ts calls Cashfree with the
// shared cashfree package (one mode per deployment, keys read from env only,
// see src/infrastructure/payments/cashfree.ts). The PL/SQL path
// (GCODE_CASHFREE_PAYMENTS_API, keys in GCODE_APP_SECRETS) is retired.
export const paymentsService = {
  createOrder: cashfree.createOrder,
  verify: cashfree.verifyOrder,
  // Cashfree's server-to-server notification: the signature is checked and
  // the order re-read from Cashfree.
  processWebhook: cashfree.processWebhook,
};
