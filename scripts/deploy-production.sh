#!/usr/bin/env bash
set -euo pipefail

echo "=================================================="
echo "  Dollarino V11.7.2 — Production Cloudflare Deploy"
echo "=================================================="

command -v npx >/dev/null 2>&1 || { echo "❌ npx not found. Install Node.js 20+."; exit 1; }

echo "1/6 Checking Version Parity Across All Surfaces..."
node scripts/version-guard.mjs

echo "2/6 Typechecking TypeScript..."
npm run typecheck

echo "3/6 Running Full Core + Worker Test Suite..."
npm test

echo "4/6 Building Production Frontend, Extensions & Worker Assets..."
node scripts/build-extensions.mjs
npm run build
npm run build:android

echo "5/6 Applying Remote D1 Migrations (0001..0058)..."
npx wrangler d1 migrations apply dollarino-db --remote

echo "6/6 Deploying Unified Worker + Static Assets + Durable Object..."
npx wrangler deploy

echo ""
echo "✅ Deploy Complete!"
echo "Next checklist:"
echo "  1. Ensure Cloudflare Secrets are set (once per instance):"
echo "       openssl rand -hex 32   | npx wrangler secret put SESSION_JWT_SECRET"
echo "       openssl rand -base64 32 | npx wrangler secret put MASTER_ENCRYPTION_KEY"
echo "       npx wrangler secret put TELEGRAM_BOT_TOKEN"
echo "       npx wrangler secret put HILINKUP_API_KEY"
echo "       npx wrangler secret put PUBLIC_WEB_URL"
echo "  2. Open your deployed domain -> first signup becomes Owner automatically."
echo "  3. In Admin Panel -> Check 'Production Readiness' & set TRC20 / BEP20 receiver wallet."
echo "  4. Call POST /api/webhook/telegram/setup as Owner to register @Dollarino_bot webhook."
