#!/usr/bin/env bash
# Installs the newest version. Run on the VM:  sudo /opt/spades/deploy/update.sh
# The new version is built in a separate folder, so if anything fails the running one is left alone.
set -euo pipefail

APP=/opt/spades
NEW=/opt/spades.new
OLD=/opt/spades.old

# Builds the new version beside the running one, backs up, swaps the folders and restarts.
# If the new version does not answer within about 30 seconds, it swaps back and exits with 1.
main() {
  rm -rf "$NEW"
  git -C "$APP" fetch --quiet origin
  git clone --quiet "$APP" "$NEW"
  git -C "$NEW" remote set-url origin "$(git -C "$APP" remote get-url origin)"
  git -C "$NEW" fetch --quiet origin
  git -C "$NEW" checkout --quiet -B "$(git -C "$APP" branch --show-current)" "$(git -C "$APP" rev-parse '@{upstream}')"
  git -C "$NEW" branch --quiet --set-upstream-to "$(git -C "$APP" rev-parse --abbrev-ref '@{upstream}')"
  "$NEW/deploy/build.sh" "$NEW"

  (umask 077 && runuser -u spades -- /usr/bin/node "$NEW/deploy/backup.ts" /var/lib/spades/spades.db /var/lib/spades/backups --kind deploy)
  rm -rf "$OLD"
  mv "$APP" "$OLD"
  mv "$NEW" "$APP"
  systemctl restart spades

  for _ in $(seq 30); do
    if curl -fsS http://127.0.0.1:3000/healthz >/dev/null 2>&1; then
      echo "Updated to $(git -C "$APP" log -1 --format='%h %s')"
      return
    fi
    sleep 1
  done

  echo "The new version did not start. Going back to the old one." >&2
  rm -rf "$NEW"
  mv "$APP" "$NEW"
  mv "$OLD" "$APP"
  systemctl restart spades
  exit 1
}

# Read the whole script before running it, because it replaces its own folder.
main "$@"
