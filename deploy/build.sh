#!/usr/bin/env bash
# Installs the packages and builds the site in FOLDER. Run as root:  deploy/build.sh FOLDER
# Packages' own code runs only as a separate user, in a temporary copy, so a bad one can't control
# the VM or read the database. Only the finished site is copied back.
set -euo pipefail

BUILDER=spades-build
WORK=

# Removes the temporary copy, however the script ends.
clean_up() {
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
}

# Builds as the separate user, checks the result, then installs the packages the game needs to run.
# Argument: the folder that holds the project.
main() {
  local app
  app=$(cd "$1" && pwd)
  id "$BUILDER" >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$BUILDER"

  WORK=$(mktemp -d)
  trap clean_up EXIT
  mkdir "$WORK/home" "$WORK/site"
  git -C "$app" archive HEAD | tar -x -C "$WORK/site"
  chown -R "$BUILDER:$BUILDER" "$WORK"

  # setsid keeps the build away from this terminal, where it could otherwise type commands as root.
  # shellcheck disable=SC2016
  setsid --wait runuser -u "$BUILDER" -- env -i PATH="$PATH" HOME="$WORK/home" \
    bash -c 'cd "$1" && npm ci --no-fund --no-audit && npm run build' build "$WORK/site" </dev/null
  pkill -KILL -u "$BUILDER" || true # anything the build left running

  if [ -n "$(find "$WORK/site/dist" ! -type f ! -type d)" ]; then
    echo "The build contains something unexpected, such as a link. Not using it." >&2
    exit 1
  fi

  # Without install scripts, this downloads and checks packages but runs none of their code.
  (cd "$app" && npm ci --omit=dev --ignore-scripts --no-fund --no-audit)
  rm -rf "$app/dist"
  cp -r --no-preserve=mode,ownership "$WORK/site/dist" "$app/dist"
}

main "$@"
