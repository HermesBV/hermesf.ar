#!/usr/bin/env bash
# Baja los respaldos de hermesf.ar del VPS a la PC de Hermes (Linux): la copia fuera del VPS.
#
#   deploy/bajar-respaldos.sh [carpeta destino] [host de ssh]   por omisión: ~/Respaldos/hermesfar desde «h-vps»
#
# Los respaldos son del usuario del servicio (no los puede leer `fisterra`, el usuario de Hermes). En el VPS hay una sola regla de
# sudo sin contraseña, que permite exactamente este tar de solo lectura (receta §9):
#   fisterra ALL=(root) NOPASSWD: /usr/bin/tar -C /var/backups -cf - hermesfar
set -euo pipefail

DESTINO="${1:-$HOME/Respaldos/hermesfar}"
HOST="${2:-${HERMESFAR_HOST:-h-vps}}"
mkdir -p "$DESTINO"
chmod 700 "$DESTINO"
cd "$DESTINO"

ssh "$HOST" sudo -n /usr/bin/tar -C /var/backups -cf - hermesfar | tar -xf - --strip-components=1
echo "Respaldos en $DESTINO:"
ls -1 | tail -5
