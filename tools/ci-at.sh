#!/usr/bin/env bash
# Runs a command with this machine's clock moved to $AT, and puts the clock back. A throwaway CI machine only.
# The move is worked out once a job, so a second command starts later than the first ended.
set -u
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "ci-at: not a CI machine"; exit 2; }
sudo systemctl stop chrony chronyd systemd-timesyncd >/dev/null 2>&1
f="${RUNNER_TEMP:-/tmp}/ci-at-moved"
[ -f "$f" ] || echo $(( $(date -d "$AT" +%s) - $(date +%s) )) > "$f"
moved=$(cat "$f"); real=$(date +%s); up=$(cut -d. -f1 /proc/uptime)
sudo date -s "@$(( real + moved ))"
"$@"; rc=$?
sudo date -s "@$(( real + $(cut -d. -f1 /proc/uptime) - up ))"
exit $rc
