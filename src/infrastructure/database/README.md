# Database infrastructure

A thin, vendor-neutral data-access layer. App code talks to the
`DatabaseClient` interface; the concrete database is chosen at runtime by
`DB_DRIVER`: Oracle (node-oracledb **Thin mode** — no Instant Client
required) or Postgres (node-postgres, e.g. Supabase).

```
src/infrastructure/database/
├── index.ts          # public entry: getDatabase(), closeDatabase(), types
├── types.ts          # DatabaseClient / Transaction / config contracts
├── errors.ts         # DatabaseError with vendor-neutral codes
├── config.ts         # reads env → DatabaseConfig
└── drivers/
    ├── oracle.ts     # node-oracledb (Thin) implementation
    └── postgres.ts   # node-postgres implementation
```

## Usage (server only — route handlers, server components, server actions)

```ts
import { getDatabase, DatabaseError } from "@/infrastructure/database";

const db = await getDatabase();

const events = await db.query<{ id: number; title: string }>(
  "SELECT id, title FROM events WHERE status = :status",
  { status: "PUBLISHED" },
);

await db.transaction(async (tx) => {
  await tx.execute("INSERT INTO a (x) VALUES (:x)", { x: 1 });
  await tx.execute("UPDATE b SET y = :y", { y: 2 });
}); // commits on resolve, rolls back on throw

try {
  await db.execute("INSERT INTO users (email) VALUES (:email)", { email });
} catch (err) {
  if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION") {
    /* already registered */
  }
}
```

Conventions every driver honours:

- Named binds (`:name`) in SQL.
- Result column names are **lower-cased**.
- LOBs come back as `string` / `Buffer`; booleans bind as `1`/`0` on Oracle.
- Errors are `DatabaseError` with a `code` — don't inspect driver-specific
  errors in app code.

Only ever import from `@/infrastructure/database`, never from `./drivers/*`.

## Configuration

| Variable               | Required | Notes                                                        |
| ---------------------- | -------- | ------------------------------------------------------------ |
| `DB_DRIVER`            | no       | `oracle` (default) or `postgres`                             |
| `DB_USER`              | yes      | Schema user                                                  |
| `DB_PASSWORD`          | yes      |                                                              |
| `DB_CONNECT_STRING`    | yes      | EZConnect, TNS alias, or full descriptor                     |
| `DB_WALLET_DIR`        | mTLS     | Unzipped wallet dir (contains `tnsnames.ora`, `ewallet.pem`) |
| `DB_WALLET_PEM_BASE64` | mTLS     | `base64 -w0 ewallet.pem`, instead of `DB_WALLET_DIR` (Vercel) |
| `DB_WALLET_PASSWORD`   | mTLS     | Password chosen when downloading the wallet                  |
| `DATABASE_URL`         | postgres | `postgres://user:password@host:port/db`                       |
| `DB_SSL`               | no       | postgres: `false` turns TLS off (local only), default on      |
| `DB_SSL_CA_BASE64`     | no       | postgres: `base64 -w0` of the server CA; verifies the server |
| `DB_SCHEMA`            | no       | oracle: schema unqualified names resolve to                  |
| `PG_SCHEMA`            | no       | postgres: same (search_path), default `public`               |
| `DB_POOL_MIN`          | no       | default `0`                                                  |
| `DB_POOL_MAX`          | no       | default `4`                                                  |
| `DB_POOL_IDLE_TIMEOUT` | no       | seconds, default `60`                                        |

### Supabase (Postgres)

- Use the **Session pooler** string (_Connect → Session pooler_):
  `postgres://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`.
  The direct host `db.<ref>.supabase.co` is IPv6-only, and the transaction
  pooler (port 6543) can't keep a transaction's session settings.
- TLS is on by default. Without `DB_SSL_CA_BASE64` the link is encrypted but
  the server isn't verified (libpq `sslmode=require`); set it to the CA from
  _Database settings → SSL configuration_ to verify. `sslmode` in the URL is
  ignored.
- Things only Oracle has fail loudly on Postgres: PL/SQL calls (the
  `RETURNING … INTO :out` form of `call()` is translated; anything else
  isn't), APEX mail (`MAIL_DRIVER`) and `gcode_whatsapp_api`.
- `DB_DRIVER=postgres` also defaults `PAYMENTS_DRIVER` to `node`.

### Autonomous Database

- **TLS (walletless)** — enable it in the ADB console (_Network → Mutual TLS
  authentication: Not required_ + an ACL), then copy a TLS connection string
  from _Database connection_ into `DB_CONNECT_STRING`. No wallet vars needed.
- **mTLS (wallet)** — download the wallet, unzip it somewhere outside the
  repo, set `DB_WALLET_DIR`/`DB_WALLET_PASSWORD`, and use a TNS alias such as
  `gcdev01_high` as `DB_CONNECT_STRING`.
- **mTLS on Vercel** (no wallet on disk) — set `DB_WALLET_PEM_BASE64` to
  `base64 -w0 ewallet.pem` and `DB_WALLET_PASSWORD`, and use the alias's full
  `(description=…)` from `tnsnames.ora` as `DB_CONNECT_STRING`.

## Adding another database

1. Add the driver name to `DatabaseDriver` and its config shape to the
   `DatabaseConfig` union in `types.ts`.
2. Read its env vars in `config.ts` (and add it to `SUPPORTED_DRIVERS`).
3. Create `drivers/<name>.ts` exporting `create<Name>Client(config)` that
   returns a `DatabaseClient` — translate `:name` binds if the vendor uses
   positional placeholders, lower-case column names, and map native errors
   to `DatabaseError` codes.
4. Add a `case` to `createClient()` in `index.ts`.
5. If the package uses native/Node-only features, add it to
   `serverExternalPackages` in `next.config.ts`.

Nothing outside this folder changes — as long as callers stick to portable
SQL. Write `CURRENT_TIMESTAMP`, `COALESCE`, `CAST(x AS VARCHAR(40))`,
`INTERVAL '15' MINUTE`, `FETCH FIRST n ROWS ONLY`, `SELECT …` without
`FROM dual`, and bind strings straight into numeric columns (no
`TO_NUMBER`). The few fragments with no common form live in
`src/server/db/dialect.ts`; branch on `db.driver` only where there's
genuinely no portable SQL (e.g. the rate-limit upsert).
