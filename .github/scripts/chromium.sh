#!/usr/bin/env bash
# Install the browser tests' headless Chromium while other work runs.
#   chromium.sh start  begin installing in the background
#   chromium.sh wait   wait for it, print its log and exit with its result
set -euo pipefail
state="${RUNNER_TEMP:?}/chromium"
case "${1:-}" in
  start)
    rm -rf "$state" && mkdir "$state"
    # Every browser test runs headless, so the headless shell is enough.
    (status=0; npx --no-install playwright install --with-deps --only-shell chromium || status=$?
      echo "$status" > "$state/status") > "$state/log" 2>&1 &
    ;;
  wait)
    [ -d "$state" ] || { echo 'chromium.sh start has not run' >&2; exit 1; }
    for _ in $(seq 900); do [ -s "$state/status" ] && break; sleep 1; done
    cat "$state/log"
    [ -s "$state/status" ] || { echo 'The Chromium install did not finish within 15 minutes' >&2; exit 1; }
    exit "$(cat "$state/status")"
    ;;
  *) echo 'usage: chromium.sh start|wait' >&2; exit 2 ;;
esac
