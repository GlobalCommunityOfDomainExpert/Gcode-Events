import "server-only";
import { getDatabase, type Queryable } from "@/infrastructure/database";

// SQL for account lookups and guest OTPs — a port of AUTH_PKG, which
// can't be called from here because it answers through ORDS (HTP.print).
//
// USER_ID is a 30-40 digit number made from SYS_GUID (trigger
// GCODE_USERS_BIU), past JS number precision — always TO_CHAR it.

export interface UserRow {
  user_id: string;
  email: string;
  full_name: string;
  role_id: number | null;
  role_name: string | null;
  password_hash: string | null;
  [key: string]: unknown;
}

const USER_COLUMNS = `CAST(u.user_id AS VARCHAR(40)) AS user_id, u.email, u.full_name,
  u.role_id, r.role_name, u.password_hash`;

function authRepository(db: Queryable) {
  return {
    async findUserById(userId: string): Promise<UserRow | null> {
      return db.queryOne<UserRow>(
        `SELECT ${USER_COLUMNS}
           FROM gcode_users u LEFT JOIN gcode_roles r ON r.role_id = u.role_id
          WHERE u.user_id = :userId`,
        { userId },
      );
    },

    // ── Guest OTPs (GCODE_PENDING_USERS) ─────────────────────────────────

    // Guest checkout: verifies an email without creating an account, and
    // never touches a password already on the pending row.
    async upsertPendingGuest(p: {
      email: string;
      fullName: string | null;
      otp: string;
    }): Promise<void> {
      await db.execute(
        `MERGE INTO gcode_pending_users t
         USING (SELECT CAST(:email AS VARCHAR(4000)) AS email) s ON (t.email = s.email)
         WHEN MATCHED THEN UPDATE SET
           full_name = COALESCE(t.full_name, :fullName),
           otp_code = :otp, expires_at = CURRENT_TIMESTAMP + INTERVAL '15' MINUTE,
           is_verified = 'N'
         WHEN NOT MATCHED THEN
           INSERT (email, full_name, otp_code, expires_at)
           VALUES (:email, :fullName, :otp, CURRENT_TIMESTAMP + INTERVAL '15' MINUTE)`,
        p,
      );
    },

    // True when the code matched an unexpired OTP.
    async markPendingVerified(email: string, code: string): Promise<boolean> {
      const updated = await db.execute(
        `UPDATE gcode_pending_users SET is_verified = 'Y'
          WHERE email = :email
            AND UPPER(TRIM(otp_code)) = UPPER(TRIM(:code))
            AND expires_at > CURRENT_TIMESTAMP`,
        { email, code },
      );
      return updated > 0;
    },
  };
}

export type AuthRepository = ReturnType<typeof authRepository>;

export async function getAuthRepository(): Promise<AuthRepository> {
  return authRepository(await getDatabase());
}

// Runs `work` in one transaction: everything commits together or not at all
// (an OTP row is never saved if its email fails to send).
export async function inAuthTransaction<T>(
  work: (repo: AuthRepository) => Promise<T>,
): Promise<T> {
  const db = await getDatabase();
  return db.transaction((tx) => work(authRepository(tx)));
}
