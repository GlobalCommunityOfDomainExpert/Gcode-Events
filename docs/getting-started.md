---
title: "Getting Started"
description: "Setting up gcode-core-events locally."
---

# Quick Start

Welcome to the **gcode-core-events** documentation!

## Prerequisites
- Node.js (v18+)
- Oracle Cloud Infrastructure (OCI) Credentials
- Google OAuth API Keys

## Environment Setup
Copy the `.env.example` file to `.env.local` and fill in the dummy values for your API keys.

```bash
cp .env.example .env.local
```

### Email and storage providers

Database, email and object storage are picked separately: any `DB_DRIVER`
works with any `MAIL_DRIVER` and any `STORAGE_DRIVER`.

| Variable | Values | Default |
|---|---|---|
| `MAIL_DRIVER` | `apex` (APEX_MAIL through the database), `smtp` | `apex` |
| `STORAGE_DRIVER` | `s3` (any S3-compatible API, OCI included) | `s3` |

`apex` sends through APEX_MAIL, which lives in Oracle. With
`DB_DRIVER=oracle` it reuses the app's pool. With `DB_DRIVER=postgres`, or
when any `APEX_MAIL_DB_*` is set, it opens its own Oracle pool (1 connection;
`APEX_MAIL_DB_POOL_MAX` to change) from `APEX_MAIL_DB_USER`,
`APEX_MAIL_DB_PASSWORD`, `APEX_MAIL_DB_CONNECT_STRING`,
`APEX_MAIL_DB_WALLET_DIR` (or `_WALLET_PEM_BASE64`), `APEX_MAIL_DB_WALLET_PASSWORD`
and `APEX_MAIL_DB_SCHEMA`. Each falls back to the matching `DB_*` value, so
when the Oracle `DB_*` settings stay in place nothing more is needed.

`smtp` needs `SMTP_HOST`, `SMTP_FROM`, and usually `SMTP_USER` and
`SMTP_PASSWORD`. `SMTP_PORT` defaults to 587 with STARTTLS required; set
`SMTP_SECURE=true` for port 465.

`s3` needs `STORAGE_REGION`, `STORAGE_ACCESS_KEY_ID`,
`STORAGE_SECRET_ACCESS_KEY` and `STORAGE_PUBLIC_URL` (where public objects
are served; `{bucket}` in it is replaced by the bucket name). Set
`STORAGE_ENDPOINT` for anything but AWS. For OCI Object Storage:

- `STORAGE_ENDPOINT=https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`
- `STORAGE_REGION=<region>`, e.g. `ap-hyderabad-1`
- `STORAGE_PUBLIC_URL=https://objectstorage.<region>.oraclecloud.com/n/<namespace>/b/{bucket}/o`
- keys from OCI Console → profile → Customer secret keys (a new key can take
  a few minutes to work everywhere)
- the buckets must be in the tenancy's "Amazon S3 Compatibility API
  Designated Compartment"

Keep `OCI_REGION` and `OCI_NAMESPACE` set: links saved before the switch
from the OCI SDK (key with `%2F`) are recognised through them. Set `NEXT_PUBLIC_STORAGE_HOST` to the host of `STORAGE_PUBLIC_URL`
so the organiser pages play uploaded audio through the proxy.

Buckets:

| Bucket | Variable (older name) | Access |
|---|---|---|
| Audio submissions | `STORAGE_AUDIO_BUCKET` (`OCI_BUCKET_NAME`) | public read |
| Gallery photos, partner logos | `STORAGE_MEDIA_BUCKET` (`OCI_MEDIA_BUCKET_NAME`) | public read |
| Event cover and card images | `STORAGE_EVENTS_BUCKET` (`OCI_EVENTS_BUCKET_NAME`), default `events` | public read |
| Live-room recordings | `STORAGE_RECORDINGS_BUCKET` (`OCI_RECORDINGS_BUCKET_NAME`) | private |

## Running the Development Server
Install dependencies and start the Next.js App Router server:
```bash
npm install
npm run dev
```

## Component Library
We use **Storybook** for our component library. Stories are stored in `.storybook/stories/` mirroring our atomic design structure.

To start Storybook:
```bash
npm run storybook
```
