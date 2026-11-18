#!/usr/bin/env bash
# Deploys the API on the EC2 instance: update code → install prod deps → migrate → restart services.
# Run on the server as a sudoer:  sudo -E bash /opt/tay/deploy/scripts/deploy-api.sh
# Assumes: code checked out at /opt/tay (git), owned by user "tay"; env file at /etc/tay/backend.env;
#          Node >= 20 and corepack/pnpm available; services from deploy/systemd installed.
set -euo pipefail

APP_ROOT="${APP_ROOT:-/opt/tay}"
BACKEND="$APP_ROOT/backend"
BRANCH="${BRANCH:-main}"
ENV_FILE="${ENV_FILE:-/etc/tay/backend.env}"
APP_USER="${APP_USER:-tay}"
PNPM="${PNPM:-npx -y pnpm@11}"

as_app() { sudo -u "$APP_USER" -H bash -c "$*"; }

echo "==> Updating code ($BRANCH)"
if [ -d "$APP_ROOT/.git" ]; then
  as_app "cd '$APP_ROOT' && git fetch --prune origin && git checkout '$BRANCH' && git reset --hard 'origin/$BRANCH'"
else
  # Placeholder for rsync-based deploys from CI / a workstation, e.g.:
  #   rsync -az --delete --exclude node_modules --exclude .env --exclude storage ./backend/ tay@api:/opt/tay/backend/
  echo "    $APP_ROOT is not a git checkout; assuming code was rsynced already"
fi

echo "==> Installing production dependencies"
as_app "cd '$BACKEND' && $PNPM install --prod --frozen-lockfile"

echo "==> Running database migrations"
# Same environment as the services: systemd parses the env file (bash `source` would choke on values like
# MAIL_FROM=tay.co.in <no-reply@tay.co.in>).
systemd-run --wait --pipe --collect --quiet -p User="$APP_USER" -p WorkingDirectory="$BACKEND" \
  -p EnvironmentFile="$ENV_FILE" -E NODE_ENV=production /usr/bin/node src/scripts/migrate.js

echo "==> Restarting services"
systemctl restart tay-api
if systemctl is-enabled --quiet tay-worker 2>/dev/null; then systemctl restart tay-worker; fi

echo "==> Health check"
PORT="$(grep -E '^PORT=' "$ENV_FILE" | cut -d= -f2 || true)"
for i in $(seq 1 20); do
  if curl -fsS "http://127.0.0.1:${PORT:-3000}/health" >/dev/null; then
    curl -fsS "http://127.0.0.1:${PORT:-3000}/health"; echo
    echo "==> Deployed"
    exit 0
  fi
  sleep 1
done
echo "!! API did not become healthy; recent logs:" >&2
journalctl -u tay-api -n 50 --no-pager >&2
exit 1
