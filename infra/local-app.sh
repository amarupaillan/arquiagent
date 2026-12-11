#!/bin/bash
# Deja la app corriendo en este Mac para usarla desde el iPad por el wifi de la casa u oficina.
#
#   infra/local-app.sh start    compila y la deja andando en el puerto 3000
#   infra/local-app.sh stop     la apaga
#   infra/local-app.sh status   dice si está andando y en qué dirección
#
# Corre desacoplada de la terminal (doble fork + setsid): sigue viva si se cierra la sesión, pero no
# si el Mac se reinicia. No usa launchd porque macOS le bloquea la carpeta Escritorio.
# `caffeinate` evita que el Mac se duerma mientras la app está andando.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEB="$ROOT/apps/web"
PORT="${PORT:-3000}"
LOG="${ARQUIAGENT_LOG:-$HOME/Library/Logs/arquiagent-app.log}"

# Sin nadie en el puerto, lsof termina con error: no es una falla.
pid_on_port() { { lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null || true; } | head -1; }

# Solo se apaga lo que es de esta carpeta: otro programa puede estar usando el puerto.
is_ours() { [ "$(lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" = "$WEB" ]; }

address() {
  local ip
  ip="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
  echo "http://${ip:-localhost}:$PORT"
}

detach() { # log cwd cmd...
  /usr/bin/python3 - "$@" <<'PY'
import os, sys
log, cwd, argv = sys.argv[1], sys.argv[2], sys.argv[3:]
if os.fork():
    sys.exit(0)
os.setsid()
if os.fork():
    os._exit(0)
os.chdir(cwd)
fd = os.open(log, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
os.dup2(fd, 1)
os.dup2(fd, 2)
os.dup2(os.open("/dev/null", os.O_RDONLY), 0)
os.execvp(argv[0], argv)
PY
}

stop() {
  local pid
  pid="$(pid_on_port)"
  if [ -z "$pid" ]; then return 0; fi
  if ! is_ours "$pid"; then
    echo "El puerto $PORT lo usa otro programa (proceso $pid). No lo toco." >&2
    exit 1
  fi
  kill "$pid"
  for _ in $(seq 1 50); do
    if [ -z "$(pid_on_port)" ]; then return 0; fi
    sleep 0.1
  done
  echo "La app no se apagó a tiempo." >&2
  exit 1
}

case "${1:-status}" in
  start)
    (cd "$ROOT" && NEXT_TELEMETRY_DISABLED=1 pnpm --filter @arquiagent/web build)
    stop
    detach "$LOG" "$WEB" /usr/bin/caffeinate -is pnpm exec next start -H 0.0.0.0 -p "$PORT"
    for _ in $(seq 1 100); do
      if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/ingresar"; then
        echo "Andando en $(address)"
        exit 0
      fi
      sleep 0.2
    done
    echo "No respondió. Mire $LOG" >&2
    exit 1
    ;;
  stop)
    stop
    echo "Apagada"
    ;;
  status)
    if [ -n "$(pid_on_port)" ]; then echo "Andando en $(address)"; else echo "Apagada"; fi
    ;;
  *)
    echo "Uso: $0 start|stop|status" >&2
    exit 2
    ;;
esac
