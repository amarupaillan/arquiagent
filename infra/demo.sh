#!/bin/bash
# Abre la demostración en este computador: planos de ejemplo, sin la base de datos ni las cuentas.
#
#   infra/demo.sh          con un lector de mentira: no usa la IA ni gasta
#   infra/demo.sh --ia     con la IA de verdad, por la suscripción de Claude de este computador
#   infra/demo.sh --nuevo  deja los tres planos de ejemplo como nuevos antes de abrir
#
# Se cierra con Ctrl+C. Solo responde en este computador: no sirve desde el iPad.
set -euo pipefail

cd "$(dirname "$0")/.."
[ -d node_modules ] || pnpm install --frozen-lockfile
# El PDF y el DXF los dibuja Python.
[ -x .venv/bin/python ] || uv sync --frozen --no-dev --package arquiagent-cad-worker

for option in "$@"; do
  case "$option" in
    --ia) export ARQUIAGENT_DEMO_AI=real AI_PROVIDER=claude-cli ;;
    --nuevo) fresh=1 ;;
    *) echo "No conozco la opción $option" >&2; exit 2 ;;
  esac
done

# `three` todavía no es dependencia de la app: se usa el que haya en el visor de prueba de alguna copia
# de este repo. Sin él, el botón Maqueta queda apagado.
while read -r copy; do
  three="$copy/spikes/s4-sculta/viewer/node_modules/three/build"
  if [ -f "$three/three.module.js" ]; then export ARQUIAGENT_THREE_DIR="$three"; break; fi
done < <(git worktree list --porcelain | sed -n 's/^worktree //p')
[ -n "${ARQUIAGENT_THREE_DIR:-}" ] || echo "Sin three.js: la maqueta queda apagada."

if [ -n "${fresh:-}" ] || [ ! -f apps/web/.demo/db.json ]; then
  pnpm --filter @arquiagent/web demo:seed
fi
echo "Abra http://127.0.0.1:3461/planos"
exec pnpm --filter @arquiagent/web demo
