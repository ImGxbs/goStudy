#!/usr/bin/env bash
# Study Platform — one-command environment setup (Stage 1).
# Usage:
#   bash tools/setup.sh           # check tools, install, verify
#   bash tools/setup.sh --dev     # same, then start Expo dev server
#   bash tools/setup.sh --tunnel  # same, then start with tunnel (any network)
set -euo pipefail

cd "$(dirname "$0")/.."

# Expo SDK 58 tooling requires Node ^22.13.0 || ^24.3.0 || ^26.0.0.
# (Gabriel's older Node 20.20.1 in /opt is not sufficient anymore.)

echo "==> Node: $(node -v 2>/dev/null || echo 'NOT FOUND')"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js ^22.13.0 || ^24.3.0 is required (Expo SDK 58). Install it, then run this script again."
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Node $(node -v) is too old: Expo SDK 58 requires Node ^22.13.0 || ^24.3.0."
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "==> pnpm not found; enabling via corepack (pnpm@9.15.4)"
  corepack enable
  corepack prepare pnpm@9.15.4 --activate
fi
echo "==> pnpm: $(pnpm -v)"

echo "==> Installing dependencies (first run can take a few minutes)"
pnpm install

echo "==> Typecheck"
pnpm run typecheck
echo "==> Lint"
pnpm run lint
echo "==> Tests"
pnpm run test

echo ""
echo "Setup complete. All checks passed."
echo "Next: install Expo Go on the Galaxy S24+ (same Wi-Fi), then run:"
echo "  pnpm dev"

case "${1:-}" in
  --dev)
    echo "==> Starting Expo dev server (scan the QR code with Expo Go)"
    exec pnpm dev
    ;;
  --tunnel)
    echo "==> Starting Expo dev server with tunnel (scan the QR code with Expo Go)"
    exec pnpm --filter @study-platform/mobile start --tunnel
    ;;
esac
