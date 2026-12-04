#!/usr/bin/env bash
# Lance le serveur de propagation (PyTorch) et le site 3D. Ctrl+C arrête les deux.
set -e
cd "$(dirname "$0")"
trap 'kill 0' EXIT
(cd sim && .venv/bin/python -m firesim.server) &
(cd web && npm run dev -- --host 127.0.0.1) &
echo "Ouvrez http://127.0.0.1:5173"
wait
