#!/bin/sh
set -e
echo "Applying database migrations..."
npx prisma migrate deploy
if [ "$SEED_ON_START" = "true" ]; then
  echo "Seeding demo data..."
  node -e "require('child_process').execSync('npx prisma db seed', {stdio:'inherit'})" || echo "Seed skipped or failed"
fi
exec node dist/index.js
