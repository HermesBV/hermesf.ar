# Las unidades de systemd de hermesf.ar: deja /etc/systemd/system igual a las de una versión. Lo usan
# instalar-version.sh (al instalar, y al volver solo si la prueba de humo falla) y volver-atras.sh.
#
#   . deploy/unidades.sh && sincronizar_unidades /opt/hermesfar/versiones/<versión>
#
# - Copia las unidades deploy/systemd/hermesfar* de esa versión que cambiaron o que son nuevas, y saca las que ya no
#   trae (deshabilitándolas antes).
# - Si algo cambió: daemon-reload; habilita lo que tiene [Install]; arranca los timers nuevos y reinicia los que
#   cambiaron. hermesfar.service no se reinicia acá: lo reinicia quien llama, después.
# - Cada versión trae sus unidades, así que volver a una versión es sincronizar con la carpeta de esa versión.
#
# Para ensayarlo fuera del VPS: HERMESFAR_SYSTEMD (la carpeta de las unidades) y HERMESFAR_SYSTEMCTL (el comando).

UNIDADES="${HERMESFAR_SYSTEMD:-/etc/systemd/system}"
SYSTEMCTL="${HERMESFAR_SYSTEMCTL:-systemctl}"
# Lo único que puede correr una unidad: node o bash sobre el código del sitio. Otra cosa no se instala.
EXEC_PERMITIDO="${HERMESFAR_EXEC_PERMITIDO:-^(/usr/bin/node|/bin/bash) /opt/hermesfar/actual/}"

# Las unidades del sitio: archivos hermesfar*.service y hermesfar*.timer (no las carpetas .d de ajustes locales).
_es_unidad() { case "$1" in hermesfar*.service | hermesfar*.timer) return 0 ;; *) return 1 ;; esac; }
_tiene_install() { grep -q '^\[Install\]' "$1"; }
# Un paso que falla no corta: se anota, se sigue con los demás y la función termina con 1 (quien llama decide).
_paso() { "$@" || { echo "  ✗ falló: $*"; _fallo=1; }; }

sincronizar_unidades() {
	local origen="$1/deploy/systemd" f nombre destino
	local -a nuevas=() cambiadas=() sobran=()
	_fallo=0
	if [ ! -d "$origen" ]; then echo "  (la versión no trae unidades de systemd: no se tocan)"; return 0; fi
	for f in "$origen"/hermesfar*; do
		[ -f "$f" ] && _es_unidad "$(basename "$f")" || continue
		if grep -E '^ExecStart(Pre|Post)?=' "$f" | sed -E 's/^ExecStart(Pre|Post)?=[-@+!:]*//' | grep -vqE "$EXEC_PERMITIDO"; then
			echo "  ✗ $(basename "$f") corre algo fuera del sitio: no se instala ninguna unidad"
			return 1
		fi
	done
	mkdir -p "$UNIDADES"

	for f in "$origen"/hermesfar*; do
		nombre="$(basename "$f")"
		[ -f "$f" ] && _es_unidad "$nombre" || continue
		destino="$UNIDADES/$nombre"
		if [ ! -e "$destino" ]; then nuevas+=("$nombre")
		elif ! cmp -s "$f" "$destino"; then cambiadas+=("$nombre")
		fi
	done
	for destino in "$UNIDADES"/hermesfar*; do
		nombre="$(basename "$destino")"
		[ -f "$destino" ] && _es_unidad "$nombre" || continue
		[ -e "$origen/$nombre" ] || sobran+=("$nombre")
	done

	if [ $(( ${#nuevas[@]} + ${#cambiadas[@]} + ${#sobran[@]} )) -eq 0 ]; then
		echo "  unidades de systemd: sin cambios"
		return 0
	fi

	# Lo que sobra se deshabilita (y, si es un timer, se detiene) antes de borrarlo.
	for nombre in "${sobran[@]}"; do
		if _tiene_install "$UNIDADES/$nombre"; then _paso $SYSTEMCTL disable --now "$nombre"; fi
		_paso rm -f "$UNIDADES/$nombre"
		echo "  − $nombre"
	done
	for nombre in "${nuevas[@]}" "${cambiadas[@]}"; do
		_paso install -m 0644 "$origen/$nombre" "$UNIDADES/$nombre"
	done
	_paso $SYSTEMCTL daemon-reload

	for nombre in "${nuevas[@]}"; do
		echo "  + $nombre"
		_tiene_install "$UNIDADES/$nombre" || continue
		_paso $SYSTEMCTL enable "$nombre"
		case "$nombre" in *.timer) _paso $SYSTEMCTL start "$nombre" ;; esac
	done
	for nombre in "${cambiadas[@]}"; do
		echo "  ~ $nombre"
		_tiene_install "$UNIDADES/$nombre" || continue
		_paso $SYSTEMCTL enable "$nombre"
		case "$nombre" in *.timer) _paso $SYSTEMCTL restart "$nombre" ;; esac
	done
	return "$_fallo"
}
