#!/usr/bin/env bash
# Publica una versión de hermesf.ar en el VPS, desde la PC de Hermes (Linux).
#
#   deploy/publicar.sh [rama, tag o commit] [host de ssh]      por omisión: v2 en «h-vps»
#
# Entra por ssh con el usuario de Hermes y, con sudo (que le pide su contraseña: nadie publica sin él), muestra qué
# versión se va a publicar y qué cambia, y pide confirmarlo. Recién entonces corre el instalador de ese commit exacto
# (no el de la versión que está andando: un cambio en la instalación o en las unidades rige desde esa misma versión).
# La instalación respalda, arma la versión aparte y sin root, pone sus unidades, la prueba y, si falla, vuelve sola a
# la anterior (docs/despliegue/receta.md).
set -euo pipefail

REF="${1:-v2}"
HOST="${2:-${HERMESFAR_HOST:-h-vps}}"
if ! [[ "$REF" =~ ^[A-Za-z0-9._/-]+$ ]]; then echo "La versión «$REF» tiene caracteres raros." >&2; exit 2; fi

# En el VPS: actualiza el clon y muestra qué se va a publicar: el commit, su autor y fecha, y qué cambia respecto de lo que
# está andando (si cambia deploy/, el detalle entero: es lo que corre como root). Recién con «s» saca deploy/ de ESE
# commit (no de la rama, que podría moverse mientras tanto) y corre su instalador con el commit fijo.
REMOTO=$(cat <<FIN
set -euo pipefail
R=/opt/hermesfar/repo
I=/opt/hermesfar/instalador
[ -d "\$R/.git" ] || git clone --quiet https://github.com/HermesBV/hermesf.ar.git "\$R"
git -C "\$R" fetch --quiet --tags origin
C=\$(git -C "\$R" rev-parse --verify "origin/${REF}^{commit}" 2>/dev/null || git -C "\$R" rev-parse --verify "${REF}^{commit}")
A=\$(cat /opt/hermesfar/actual/COMMIT 2>/dev/null || true)
echo
git -C "\$R" log -1 --format='Versión a publicar: %H%n  %an, %ad%n  %s' --date=format:'%d/%m/%Y %H:%M' "\$C"
if [ -n "\$A" ] && git -C "\$R" cat-file -e "\$A^{commit}" 2>/dev/null; then
	echo "Ahora corre: \${A:0:10}. Lo que cambia:"
	git -C "\$R" --no-pager log --format='  %h %s' "\$A..\$C" | head -n 30
	git -C "\$R" --no-pager diff --stat "\$A" "\$C" | tail -n 1
	if ! git -C "\$R" diff --quiet "\$A" "\$C" -- deploy/; then
		echo; echo "Cambia la instalación (deploy/), que corre como root:"
		git -C "\$R" --no-pager diff "\$A" "\$C" -- deploy/
	fi
else
	echo "(primera publicación)"
fi
echo
read -rp "¿Publico \${C:0:10}? Escribí s para seguir: " SI
[ "\$SI" = "s" ] || { echo "No publiqué nada."; exit 1; }
rm -rf "\$I" && mkdir -p "\$I"
git -C "\$R" archive "\$C" deploy | tar -x -C "\$I"
exec bash "\$I/deploy/instalar-version.sh" "\$C"
FIN
)

echo "Publicando ${REF} en ${HOST} (sudo te va a pedir tu contraseña del VPS)…"
# Va en base64 para que llegue entero sea cual sea el shell del usuario en el VPS.
B64=$(printf '%s' "$REMOTO" | base64 -w0)
ssh -t "$HOST" "sudo bash -c \"\$(echo $B64 | base64 -d)\""
