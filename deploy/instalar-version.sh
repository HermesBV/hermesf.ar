#!/usr/bin/env bash
# Instala una versión de hermesf.ar en el VPS, sin cortar el sitio si algo sale mal.
#
#   sudo /opt/hermesfar/actual/deploy/instalar-version.sh [ref]     (ref: rama, tag o commit; por omisión, v2)
#
# 1. Respalda la base y media/ (scripts/respaldo.ts).
# 2. Arma la versión en /opt/hermesfar/versiones/<fecha>-<commit> (git archive, npm ci, build, sin dependencias de
#    desarrollo). Mientras tanto el sitio sigue andando con la versión actual.
# 3. Cambia el enlace /opt/hermesfar/actual a la nueva (de forma atómica) y reinicia el servicio.
# 4. Prueba de humo: el inicio, el CV, la vBiblioteca y el ingreso tienen que responder 200.
#    Si falla, vuelve sola a la versión anterior y sale con 1.
#
# Todo se puede cambiar por variables de entorno, para ensayarlo fuera del VPS (ver docs/despliegue/receta.md §9).
set -euo pipefail

REF="${1:-v2}"
RAIZ="${HERMESFAR_RAIZ:-/opt/hermesfar}"
REPO="${HERMESFAR_REPO:-https://github.com/HermesBV/hermesf.ar.git}"
DATOS="${HERMESFAR_DATOS:-/var/lib/hermesfar}"
RESPALDOS="${HERMESFAR_RESPALDOS:-/var/backups/hermesfar}"
PUERTO="${HERMESFAR_PUERTO:-4321}"
REINICIAR="${HERMESFAR_REINICIAR:-systemctl restart hermesfar}"
CONSERVAR="${HERMESFAR_VERSIONES:-5}"
export HERMESFAR_DATOS="$DATOS"

decir() { printf '\n== %s\n' "$*"; }

# La prueba de humo. Primero, que la que responde sea la versión esperada (si no, un servidor viejo que no soltó el
# puerto daría por buena una versión que ni arrancó); después, las páginas principales.
humo() {
	local esperado="$1" ruta codigo salud=""
	for _ in $(seq 1 30); do
		salud=$(curl -fsS "http://127.0.0.1:${PUERTO}/salud" 2>/dev/null || true)
		case "$salud" in *"\"commit\":\"${esperado}\""*) break ;; esac
		sleep 1
	done
	case "$salud" in
		*"\"ok\":true"*"\"commit\":\"${esperado}\""*) echo "  ✓ /salud: corre ${esperado:0:10} y la base responde" ;;
		*) echo "  ✗ /salud no muestra la versión ${esperado:0:10} (respondió: ${salud:-nada})"; return 1 ;;
	esac
	for ruta in / /cv /escritos /vbiblioteca /ingresar; do
		codigo=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PUERTO}${ruta}" || echo 000)
		if [ "$codigo" != 200 ]; then echo "  ✗ ${ruta} respondió ${codigo}"; return 1; fi
		echo "  ✓ ${ruta}"
	done
}

mkdir -p "$RAIZ/versiones"
# Ojo: readlink -f devuelve una ruta aunque el enlace no exista; por eso primero se mira que exista.
ANTERIOR=""
if [ -L "$RAIZ/actual" ] && [ -d "$RAIZ/actual" ]; then ANTERIOR="$(readlink -f "$RAIZ/actual")"; fi

decir "1. Respaldo previo"
if [ -n "$ANTERIOR" ] && [ -f "$DATOS/hermesfar.db" ]; then
	(cd "$ANTERIOR" && node scripts/respaldo.ts "$RESPALDOS")
else
	echo "  (primera instalación: no hay base que respaldar)"
fi

decir "2. Armar la versión ${REF}"
if [ ! -d "$RAIZ/repo/.git" ]; then git clone --quiet "$REPO" "$RAIZ/repo"; fi
git -C "$RAIZ/repo" fetch --quiet --tags origin
COMMIT="$(git -C "$RAIZ/repo" rev-parse --verify "origin/${REF}^{commit}" 2>/dev/null || git -C "$RAIZ/repo" rev-parse --verify "${REF}^{commit}")"
NUEVA="$RAIZ/versiones/$(date -u +%Y%m%dT%H%M%SZ)-${COMMIT:0:10}"
mkdir -p "$NUEVA"
git -C "$RAIZ/repo" archive "$COMMIT" | tar -x -C "$NUEVA"
echo "$COMMIT" > "$NUEVA/COMMIT"
(
	cd "$NUEVA"
	ASTRO_TELEMETRY_DISABLED=1 npm ci --no-audit --no-fund --loglevel=error
	npm run build --silent
	npm prune --omit=dev --no-audit --no-fund --loglevel=error
)
echo "  armada en $NUEVA"

decir "3. Cambiar a la versión nueva"
ln -sfn "$NUEVA" "$RAIZ/actual.nuevo" && mv -T "$RAIZ/actual.nuevo" "$RAIZ/actual"
[ -n "$ANTERIOR" ] && echo "$ANTERIOR" > "$RAIZ/previa"
$REINICIAR

decir "4. Prueba de humo"
if humo "$COMMIT"; then
	decir "Listo: ${COMMIT:0:10} en el aire."
	# Se conservan las últimas versiones (la actual y la previa nunca se borran).
	ls -1d "$RAIZ"/versiones/*/ | sed 's:/$::' | head -n "-${CONSERVAR}" | while read -r vieja; do
		[ "$vieja" = "$NUEVA" ] || [ "$vieja" = "$ANTERIOR" ] || rm -rf "$vieja"
	done
	exit 0
fi

decir "La prueba de humo falló: vuelvo a la versión anterior"
if [ -n "$ANTERIOR" ]; then
	ln -sfn "$ANTERIOR" "$RAIZ/actual.nuevo" && mv -T "$RAIZ/actual.nuevo" "$RAIZ/actual"
	$REINICIAR
	humo "$(cat "$ANTERIOR/COMMIT" 2>/dev/null)" || echo "  ✗ La versión anterior tampoco responde: mirá journalctl -u hermesfar -n 100"
	echo "  Si la versión nueva aplicó una migración de la base, restaurá el respaldo de recién (receta §7)."
fi
exit 1
