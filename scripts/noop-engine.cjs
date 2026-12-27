#!/usr/bin/env node
// Presence-only placeholder for `prisma generate` on Unix. Prisma 7 performs
// client generation with its bundled WASM schema build; this file prevents the
// CLI's optional native-engine download check on network-restricted machines.
// It is never used to apply migrations (scripts/db-push.ts applies real DDL).
process.exit(0);
