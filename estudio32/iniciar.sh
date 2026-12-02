#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v godot >/dev/null || { echo "Instala Godot 4 o agrega godot al PATH."; exit 1; }
python3 studio.py serve &
backend=$!
trap 'kill "$backend" 2>/dev/null || true' EXIT
for i in {1..30}; do
  if python3 studio.py health >/dev/null 2>&1; then godot --path "$PWD" "$@"; exit; fi
  if ! kill -0 "$backend" 2>/dev/null; then wait "$backend"; fi
  sleep 0.2
done
echo "El motor local no respondió."
exit 1
