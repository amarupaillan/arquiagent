#!/bin/bash
# Deja la app corriendo en este Mac para usarla desde el iPad por el wifi de la casa u oficina.
#
#   infra/local-app.sh start    arma la última versión guardada en git y la deja en el puerto 3000
#   infra/local-app.sh stop     la apaga
#   infra/local-app.sh status   dice si está andando, qué versión y en qué dirección
#
# Corre como servicio de macOS (launchd), no como proceso de la terminal o del agente que la
# encendió: sigue viva cuando esos se cierran y vuelve a partir si se cae. No parte sola después de
# reiniciar el Mac (docs/RIESGOS.md R-6).
#
# Se sirve desde una copia en ~/.local/share/arquiagent: macOS no deja que un servicio lea la
# carpeta Escritorio, y así la versión en uso no cambia mientras se programa la siguiente.
# `caffeinate` evita que el Mac se duerma mientras la app está andando.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3000}"
LOG="$HOME/Library/Logs/arquiagent-app.log"
BASE="$HOME/.local/share/arquiagent"
VERSIONS="$BASE/versions"
LABEL="cl.techline.arquiagent"
DOMAIN="gui/$(id -u)"
SERVICE="$DOMAIN/$LABEL"
# Fuera de ~/Library/LaunchAgents a propósito: ahí partiría sola en cualquier red.
PLIST="$BASE/$LABEL.plist"

# Sin nadie en el puerto, lsof termina con error: no es una falla.
pid_on_port() { { lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true; } | head -1; }

responds() { curl -fsS -o /dev/null --max-time 5 "http://127.0.0.1:$PORT/ingresar" 2>/dev/null; }

address() {
  local ip
  ip="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
  echo "http://${ip:-localhost}:$PORT"
}

# Vacío si está apagada.
running_version() {
  { launchctl print "$SERVICE" 2>/dev/null || true; } |
    sed -n 's|.*working directory = .*/versions/\([0-9a-f]*\)/.*|\1|p' | head -1
}

# Arma la versión en su propia carpeta; si ya estaba armada con la misma configuración, la reutiliza.
build() { # versión
  local dir="$VERSIONS/$1" settings="$ROOT/apps/web/.env.local"
  if [ -f "$dir/.listo" ] && cmp -s "$settings" "$dir/apps/web/.env.local"; then return 0; fi
  rm -rf "$dir"
  mkdir -p "$dir"
  git -C "$ROOT" archive "$1" | tar -x -C "$dir"
  # Antes de compilar: Next deja la dirección y la clave pública dentro de las páginas.
  install -m 600 "$settings" "$dir/apps/web/.env.local"
  cd "$dir"
  pnpm install --frozen-lockfile
  NEXT_TELEMETRY_DISABLED=1 pnpm --filter @arquiagent/web build
  uv sync --frozen --no-dev --package arquiagent-cad-worker
  cd "$ROOT"
  touch "$dir/.listo"
}

write_service() { # versión
  /usr/bin/python3 - "$PLIST" "$LABEL" "$VERSIONS/$1/apps/web" "$LOG" "$PORT" \
    "$(command -v node)" "$(dirname "$(command -v claude)")" <<'PY'
import plistlib
import sys

plist, label, web, log, port, node, claude_dir = sys.argv[1:]
service = {
    "Label": label,
    "ProgramArguments": ["/usr/bin/caffeinate", "-is", node, "node_modules/next/dist/bin/next",
                         "start", "-H", "0.0.0.0", "-p", port],
    "WorkingDirectory": web,
    "EnvironmentVariables": {
        "PATH": f"{claude_dir}:/usr/bin:/bin:/usr/sbin:/sbin",
        "NEXT_TELEMETRY_DISABLED": "1",
    },
    "RunAtLoad": True,
    "KeepAlive": True,
    "ProcessType": "Interactive",
    "StandardOutPath": log,
    "StandardErrorPath": log,
}
with open(plist, "wb") as file:
    plistlib.dump(service, file)
PY
}

stop() {
  launchctl bootout "$SERVICE" 2>/dev/null || true
  for _ in $(seq 1 100); do
    if ! launchctl print "$SERVICE" >/dev/null 2>&1 && [ -z "$(pid_on_port)" ]; then return 0; fi
    sleep 0.1
  done
  echo "El puerto $PORT lo usa otro programa (proceso $(pid_on_port)). No lo toco." >&2
  exit 1
}

# Deja la versión nueva y la que estaba andando, por si hay que volver atrás.
prune() { # nueva anterior
  find "$VERSIONS" -mindepth 1 -maxdepth 1 -type d ! -name "$1" ! -name "${2:-$1}" -exec rm -rf {} +
}

case "${1:-status}" in
  start)
    for tool in git node pnpm uv claude; do
      command -v "$tool" >/dev/null || { echo "Falta instalar $tool." >&2; exit 1; }
    done
    if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
      echo "Ojo: hay cambios sin guardar en git. No van en esta versión." >&2
    fi
    version="$(git -C "$ROOT" rev-parse --short=12 HEAD)"
    previous="$(running_version)"
    build "$version"
    stop
    write_service "$version"
    launchctl bootstrap "$DOMAIN" "$PLIST"
    for _ in $(seq 1 100); do
      if responds; then
        prune "$version" "$previous"
        echo "Andando en $(address), versión $version"
        exit 0
      fi
      sleep 0.2
    done
    echo "No respondió. Últimas líneas de $LOG:" >&2
    tail -5 "$LOG" >&2
    exit 1
    ;;
  stop)
    stop
    echo "Apagada"
    ;;
  status)
    if responds; then echo "Andando en $(address), versión $(running_version)"; else echo "Apagada"; fi
    ;;
  *)
    echo "Uso: $0 start|stop|status" >&2
    exit 2
    ;;
esac
