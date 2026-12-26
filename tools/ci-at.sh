#!/usr/bin/env bash
# Runs a command with this machine's clock set to $AT, and puts the clock back. A throwaway CI machine only.
set -u
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "ci-at: not a CI machine"; exit 2; }
sudo systemctl stop chrony chronyd systemd-timesyncd >/dev/null 2>&1
real=$(date +%s); up=$(cut -d. -f1 /proc/uptime)
sudo date -s "$AT"
"$@"; rc=$?
sudo date -s "@$(( real + $(cut -d. -f1 /proc/uptime) - up ))"
exit $rc
