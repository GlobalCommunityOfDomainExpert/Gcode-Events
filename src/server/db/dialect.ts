import "server-only";
import type { DatabaseDriver } from "@/infrastructure/database";
import { TZ_STAMP } from "./timestamps";

// The few SQL fragments with no form Oracle and Postgres both accept.
// Everything else in the repositories is written to run on both.

// A toTzStamp() string bind → TIMESTAMP WITH TIME ZONE.
export function tzStampSql(driver: DatabaseDriver, bind: string): string {
  return driver === "postgres"
    ? `CAST(:${bind} AS TIMESTAMPTZ)`
    : `TO_TIMESTAMP_TZ(:${bind}, ${TZ_STAMP})`;
}

// The database user the session runs as (audit columns).
export function sessionUserSql(driver: DatabaseDriver): string {
  return driver === "postgres" ? "CURRENT_USER" : "USER";
}
