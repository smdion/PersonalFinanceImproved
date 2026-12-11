#!/usr/bin/env bash
# Builds the standalone production server as CI does, then runs scripts/perf/page-vitals.ts
# against it (demo mode, SQLite). Report-only. Run it from the repo root on the reserved runner,
# through the release tools: VM_SLOTS=4 vm.sh scripts/perf/page-vitals.sh, with LEDGR_VM_HOSTS set to it.
# Extra arguments go to page-vitals.ts (--pages, --reps, --profile). Needs Chromium:
# `npx playwright install chromium` once per runner.
set -euo pipefail

# Turbopack refuses a symlinked node_modules: hard-link a real copy of the one the runner links.
if [ -L node_modules ]; then
  target=$(readlink -f node_modules)
  rm node_modules
  cp -al "$target" node_modules
fi

export NEXT_TELEMETRY_DISABLED=1
DATABASE_URL=postgresql://build:build@localhost:5432/build \
  NEXTAUTH_SECRET=build-placeholder-secret-at-least-32-chars \
  NEXTAUTH_URL=http://localhost:3000 AUTH_TRUST_HOST=true \
  pnpm -s build

standalone=.next/standalone
cp -r .next/static "$standalone/.next/static"
[ -d public ] && cp -r public "$standalone/public"
cp -r tax-data reference-data "$standalone/"
mkdir -p "$standalone/data"
export SQLITE_PATH="$PWD/$standalone/data/ledgr.db"
printf 'SQLITE_PATH=%s\nDEMO_ONLY=true\nNEXTAUTH_SECRET=%s\nNEXTAUTH_URL=%s\nAUTH_TRUST_HOST=true\nCRON_SECRET=%s\nENCRYPTION_KEY=%s\n' \
  "$SQLITE_PATH" e2e-placeholder-secret-at-least-32-chars http://127.0.0.1:3100 \
  e2e-placeholder-cron-secret-at-least-32-chars AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= \
  > "$standalone/.env"
pnpm -s db:migrate >/dev/null
# The demo-mode server on SQLite serves this one file: seed the household into it first.
# The seed's own process reads the same placeholder environment the server's .env holds
# (no DEMO_ONLY: the seed writes).
export NEXTAUTH_SECRET=e2e-placeholder-secret-at-least-32-chars NEXTAUTH_URL=http://127.0.0.1:3100 \
  AUTH_TRUST_HOST=true CRON_SECRET=e2e-placeholder-cron-secret-at-least-32-chars \
  ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
pnpm -s tsx scripts/perf/page-vitals-seed.ts "${PAGE_VITALS_HOUSEHOLD:-e2e-d}"

exec pnpm -s tsx scripts/perf/page-vitals.ts --dir "$standalone" "$@"
