import "server-only";
import { getMailer, type EmailMessage } from "@/infrastructure/email";
import { otpEmail } from "@/server/email/account";
import { randomInt } from "node:crypto";
import { AppError } from "@/server/http/errors";
import { getAuthRepository, inAuthTransaction } from "./auth.repository";
import type { z } from "zod";
import type { guestOtpSchema, verifyOtpSchema } from "./auth.schemas";

// Guest email verification, ported from AUTH_PKG. Signing in, signing up,
// role selection and password resets live on gcode.in (GCODE-Landing-Page),
// which issues the shared session; this app only verifies it.

const OTP_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

// Same shape as DBMS_RANDOM.STRING('X', 6): six upper-case alphanumerics.
function generateOtp(): string {
  let otp = "";
  for (let i = 0; i < 6; i++)
    otp += OTP_ALPHABET[randomInt(OTP_ALPHABET.length)];
  return otp;
}

async function sendMail(message: EmailMessage): Promise<void> {
  await (await getMailer()).send(message);
}

// Sent inside the auth transaction: a mail that can't go out rolls back the
// code it carried.
async function sendOrFail(send: () => Promise<void>): Promise<void> {
  try {
    await send();
  } catch (err) {
    console.error("[auth] email send failed", err);
    throw new AppError(
      "UNAVAILABLE",
      "We couldn't send the email right now, please try again",
    );
  }
}

export const authService = {
  // Guest checkout email verification — no account is created.
  async sendGuestOtp(input: z.output<typeof guestOtpSchema>) {
    const otp = generateOtp();
    await inAuthTransaction(async (tx) => {
      await tx.upsertPendingGuest({
        email: input.email,
        fullName: input.fullName ?? null,
        otp,
      });
      await sendOrFail(() =>
        sendMail(
          otpEmail({ to: input.email, fullName: input.fullName || "there", otp }),
        ),
      );
    });
    return { message: "OTP sent to email" };
  },

  async verifyOtp(input: z.output<typeof verifyOtpSchema>) {
    const repo = await getAuthRepository();
    if (!(await repo.markPendingVerified(input.email, input.code))) {
      throw AppError.badRequest("Invalid or expired OTP");
    }
    return { message: "OTP verified successfully" };
  },
};
