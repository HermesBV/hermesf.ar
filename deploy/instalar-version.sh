#!/usr/bin/env bash
# Instala una versión de hermesf.ar en el VPS, sin cortar el sitio si algo sale mal.
#
#   sudo /opt/hermesfar/actual/deploy/instalar-version.sh [ref]     (ref: rama, tag o commit; por omisión, v2)
#
# 1. Respalda la base y media/ (scripts/respaldo.ts).
# 2. Arma la versión en /opt/hermesfar/versiones/<fecha>-<commit> (git archive, npm ci, build, sin dependencias de
#    desarrollo). Mientras tanto el sitio sigue andando con la versión actual.
# 3. Cambia el enlace /opt/hermesfar/actual a la nueva (de forma atómica), pone las unidades de systemd de la versión
#    nueva (deploy/unidades.sh: las copia, daemon-reload, habilita y reinicia los timers que cambiaron) y reinicia el
#    servicio.
# 4. Prueba de humo: el inicio, el CV, la vBiblioteca y el ingreso tienen que responder 200.
#    Si falla, vuelve sola a la versión anterior (el código y sus unidades) y sale con 1.
#
# deploy/publicar.sh corre siempre el instalador de la versión que se instala, no el de la que está andando.
# Todo se puede cambiar por variables de entorno, para ensayarlo fuera del VPS (ver docs/despliegue/receta.md §11).
set -euo pipefail

# shellcheck source=deploy/unidades.sh
. "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/unidades.sh"

REF="${1:-v2}"
RAIZ="${HERMESFAR_RAIZ:-/opt/hermesfar}"
REPO="${HERMESFAR_REPO:-https://github.com/HermesBV/hermesf.ar.git}"
DATOS="${HERMESFAR_DATOS:-/var/lib/hermesfar}"
RESPALDOS="${HERMESFAR_RESPALDOS:-/var/backups/hermesfar}"
PUERTO="${HERMESFAR_PUERTO:-4321}"
REINICIAR="${HERMESFAR_REINICIAR:-systemctl restart hermesfar}"
CONSERVAR="${HERMESFAR_VERSIONES:-5}"
ENTORNO="${HERMESFAR_ENTORNO:-/etc/hermesfar/env}"
# Quién arma la versión (npm ci y el build): un usuario sin privilegios, no root. Vacío (para ensayar), el que corre.
CONSTRUCTOR="${HERMESFAR_CONSTRUCTOR-hermesfar-build}"
# Quién corre el respaldo previo: el usuario del servicio, dueño de los datos. Vacío (para ensayar), el que corre.
SERVICIO="${HERMESFAR_SERVICIO-hermesfar}"
export HERMESFAR_DATOS="$DATOS"
# Si la vBiblioteca está en su subdominio, la prueba de humo la pide con ese nombre (y /vbiblioteca tiene que redirigir).
VBIBLIO="${HERMESFAR_VBIBLIO_HOST-$(sed -n 's/^HERMESFAR_VBIBLIO_HOST=//p' "$ENTORNO" 2>/dev/null | tail -n 1 | tr -d "\"' ")}"
# Si la puerta de ERP-H está prendida, la prueba de humo mira que sin sesión mande a la llave.
ERP="${HERMESFAR_ERP_HOST-$(sed -n 's/^HERMESFAR_ERP_HOST=//p' "$ENTORNO" 2>/dev/null | tail -n 1 | tr -d "\"' ")}"

decir() { printf '\n== %s\n' "$*"; }
como() { local quien="$1"; shift; if [ -n "$quien" ]; then runuser -u "$quien" -- "$@"; else "$@"; fi; }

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
	local rutas="/ /cv /escritos /vbiblioteca /ingresar"
	[ -n "$VBIBLIO" ] && rutas="/ /cv /escritos /ingresar"
	for ruta in $rutas; do
		codigo=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PUERTO}${ruta}" || echo 000)
		if [ "$codigo" != 200 ]; then echo "  ✗ ${ruta} respondió ${codigo}"; return 1; fi
		echo "  ✓ ${ruta}"
	done
	if [ -n "$VBIBLIO" ]; then
		codigo=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: ${VBIBLIO}" "http://127.0.0.1:${PUERTO}/" || echo 000)
		if [ "$codigo" != 200 ]; then echo "  ✗ la vBiblioteca en ${VBIBLIO} respondió ${codigo}"; return 1; fi
		echo "  ✓ la vBiblioteca en ${VBIBLIO}"
		codigo=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PUERTO}/vbiblioteca" || echo 000)
		if [ "$codigo" != 301 ]; then echo "  ✗ /vbiblioteca respondió ${codigo} (se esperaba 301 a ${VBIBLIO})"; return 1; fi
		echo "  ✓ /vbiblioteca redirige a ${VBIBLIO}"
	fi
	if [ -n "$ERP" ]; then
		codigo=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: ${ERP}" -H 'X-Forwarded-Uri: /' "http://127.0.0.1:${PUERTO}/hf-acceso/verificar" || echo 000)
		if [ "$codigo" != 302 ]; then echo "  ✗ la puerta de ${ERP} respondió ${codigo} sin sesión (se esperaba 302)"; return 1; fi
		echo "  ✓ la puerta de ${ERP}: sin sesión, a la llave"
	fi
}

mkdir -p "$RAIZ/versiones"
# Ojo: readlink -f devuelve una ruta aunque el enlace no exista; por eso primero se mira que exista.
ANTERIOR=""
if [ -L "$RAIZ/actual" ] && [ -d "$RAIZ/actual" ]; then ANTERIOR="$(readlink -f "$RAIZ/actual")"; fi

decir "1. Respaldo previo"
# Los respaldos son del usuario del servicio (las versiones viejas del instalador los hacían como root: se corrigen acá,
# así el respaldo diario los puede leer y rotar).
if [ -n "$SERVICIO" ] && [ -d "$RESPALDOS" ]; then chown -R "$SERVICIO:$SERVICIO" "$RESPALDOS"; fi
if [ -n "$ANTERIOR" ] && [ -f "$DATOS/hermesfar.db" ]; then
	(cd "$ANTERIOR" && como "$SERVICIO" env HERMESFAR_DATOS="$DATOS" node scripts/respaldo.ts "$RESPALDOS")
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
# Se arma sin root y sin los scripts de instalación de las dependencias (ninguna los necesita: better-sqlite3 y sharp
# traen sus binarios). Después la carpeta pasa a root: el servicio la lee, nadie la cambia.
if [ -n "$CONSTRUCTOR" ] && ! id -u "$CONSTRUCTOR" >/dev/null 2>&1; then
	useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$CONSTRUCTOR"
fi
[ -n "$CONSTRUCTOR" ] && chown -R "$CONSTRUCTOR:$CONSTRUCTOR" "$NUEVA"
(
	cd "$NUEVA"
	ARMAR=(env HOME="$NUEVA/.armado" npm_config_cache="$NUEVA/.armado/npm" ASTRO_TELEMETRY_DISABLED=1)
	como "$CONSTRUCTOR" "${ARMAR[@]}" npm ci --ignore-scripts --no-audit --no-fund --loglevel=error
	como "$CONSTRUCTOR" "${ARMAR[@]}" npm run build --silent
	como "$CONSTRUCTOR" "${ARMAR[@]}" npm prune --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error
)
rm -rf "$NUEVA/.armado"
[ -n "$CONSTRUCTOR" ] && chown -R root:root "$NUEVA"
echo "  armada en $NUEVA"

decir "3. Cambiar a la versión nueva"
ln -sfn "$NUEVA" "$RAIZ/actual.nuevo" && mv -T "$RAIZ/actual.nuevo" "$RAIZ/actual"
[ -n "$ANTERIOR" ] && echo "$ANTERIOR" > "$RAIZ/previa"
UNIDADES_BIEN=1
sincronizar_unidades "$NUEVA" || UNIDADES_BIEN=0
$REINICIAR

decir "4. Prueba de humo"
if [ "$UNIDADES_BIEN" = 0 ]; then echo "  ✗ las unidades de systemd no quedaron bien (arriba, qué paso falló)"; fi
if [ "$UNIDADES_BIEN" = 1 ] && humo "$COMMIT"; then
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
	sincronizar_unidades "$ANTERIOR" || echo "  ✗ las unidades de la versión anterior no quedaron bien: systemctl list-timers 'hermesfar*'"
	$REINICIAR
	humo "$(cat "$ANTERIOR/COMMIT" 2>/dev/null)" || echo "  ✗ La versión anterior tampoco responde: mirá journalctl -u hermesfar -n 100"
	echo "  Si la versión nueva aplicó una migración de la base, restaurá el respaldo de recién (receta §7)."
fi
exit 1
