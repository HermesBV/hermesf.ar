#!/usr/bin/env bash
# Vuelve a la versión anterior de hermesf.ar (la que quedó anotada en /opt/hermesfar/previa), con sus unidades de
# systemd.
#
#   sudo /opt/hermesfar/actual/deploy/volver-atras.sh                       solo el código
#   sudo /opt/hermesfar/actual/deploy/volver-atras.sh --con-base <carpeta>  el código y la base de ese respaldo
#
# Con --con-base, primero guarda la base actual aparte (por si hay que volver a ella) y después restaura la base y
# media/ del respaldo elegido (una carpeta hermesfar-AAAAMMDDTHHMMSSZ de /var/backups/hermesfar).
set -euo pipefail

# shellcheck source=deploy/unidades.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/unidades.sh"

RAIZ="${HERMESFAR_RAIZ:-/opt/hermesfar}"
DATOS="${HERMESFAR_DATOS:-/var/lib/hermesfar}"
PUERTO="${HERMESFAR_PUERTO:-4321}"
REINICIAR="${HERMESFAR_REINICIAR:-systemctl restart hermesfar}"
DETENER="${HERMESFAR_DETENER:-systemctl stop hermesfar}"
DUENO="${HERMESFAR_DUENO:-hermesfar:hermesfar}"

PREVIA="$(cat "$RAIZ/previa" 2>/dev/null || true)"
if [ -z "$PREVIA" ] || [ ! -d "$PREVIA" ]; then echo "No hay una versión anterior anotada en $RAIZ/previa." >&2; exit 1; fi
ACTUAL="$(readlink -f "$RAIZ/actual")"

if [ "${1:-}" = "--con-base" ]; then
	RESPALDO="${2:?Falta la carpeta del respaldo}"
	[ -f "$RESPALDO/hermesfar.db" ] || { echo "En $RESPALDO no hay hermesfar.db." >&2; exit 1; }
	$DETENER
	APARTE="$DATOS/antes-de-volver-$(date -u +%Y%m%dT%H%M%SZ)"
	mkdir -p "$APARTE"
	mv "$DATOS/hermesfar.db" "$APARTE/" && rm -f "$DATOS/hermesfar.db-wal" "$DATOS/hermesfar.db-shm"
	cp "$RESPALDO/hermesfar.db" "$DATOS/hermesfar.db"
	cp -n "$RESPALDO"/media/* "$DATOS/media/" 2>/dev/null || true
	chown -R "$DUENO" "$DATOS" 2>/dev/null || true
	echo "Base restaurada desde $RESPALDO (la que estaba quedó en $APARTE)."
fi

ln -sfn "$PREVIA" "$RAIZ/actual.nuevo" && mv -T "$RAIZ/actual.nuevo" "$RAIZ/actual"
echo "$ACTUAL" > "$RAIZ/previa"
sincronizar_unidades "$PREVIA" || echo "Ojo: las unidades de systemd no quedaron bien (arriba, qué paso falló)."
$REINICIAR
for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:${PUERTO}/cv" 2>/dev/null && break; sleep 1; done
codigo=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PUERTO}/" || echo 000)
echo "Ahora corre $(cat "$RAIZ/actual/COMMIT" 2>/dev/null | cut -c1-10) · el inicio responde ${codigo}."
[ "$codigo" = 200 ]
