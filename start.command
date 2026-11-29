#!/bin/sh
# Duplo clique no macOS: sobe um servidor local e abre o jogo no navegador.
cd "$(dirname "$0")" || exit 1
PORT=8000
( sleep 1 && open "http://localhost:$PORT" ) &
python3 -m http.server "$PORT"
