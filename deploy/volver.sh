#!/usr/bin/env bash
# Vuelve el VPS a la versión anterior de hermesf.ar, desde la PC de Hermes (Linux).
#
#   deploy/volver.sh [host de ssh]                                       solo el código
#   deploy/volver.sh [host de ssh] --con-base hermesfar-AAAAMMDDTHHMMSSZ  el código y la base de ese respaldo
#
# Corre deploy/volver-atras.sh con sudo en el VPS: sudo le pide la contraseña a Hermes.
set -euo pipefail

HOST="${1:-${HERMESFAR_HOST:-h-vps}}"
EXTRA=""
if [ "${2:-}" = "--con-base" ]; then
	RESPALDO="${3:?Falta el nombre del respaldo (ver: ssh h-vps sudo ls /var/backups/hermesfar)}"
	if ! [[ "$RESPALDO" =~ ^hermesfar-[0-9]{8}T[0-9]{6}Z$ ]]; then echo "«$RESPALDO» no es el nombre de un respaldo." >&2; exit 2; fi
	EXTRA="--con-base /var/backups/hermesfar/$RESPALDO"
fi

ssh -t "$HOST" "sudo bash /opt/hermesfar/actual/deploy/volver-atras.sh $EXTRA"
