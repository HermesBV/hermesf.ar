#!/usr/bin/env bash
# Publica una versión de hermesf.ar en el VPS, desde la PC de Hermes (Linux).
#
#   deploy/publicar.sh [rama, tag o commit] [host de ssh]      por omisión: v2 en «h-vps»
#
# Entra por ssh con el usuario de Hermes (fisterra) y corre con sudo el instalador de la versión que se va a instalar
# (no el de la que está andando: así un cambio en la instalación, o en las unidades de systemd, rige desde esa misma
# versión). sudo le pide la contraseña a Hermes en su terminal, así que nadie publica sin él. La instalación respalda,
# arma la versión aparte, pone sus unidades de systemd, la prueba y, si falla, vuelve sola a la anterior
# (docs/despliegue/receta.md).
set -euo pipefail

REF="${1:-v2}"
HOST="${2:-${HERMESFAR_HOST:-h-vps}}"
if ! [[ "$REF" =~ ^[A-Za-z0-9._/-]+$ ]]; then echo "La versión «$REF» tiene caracteres raros." >&2; exit 2; fi

# En el VPS: actualiza el clon, saca deploy/ de esa versión a /opt/hermesfar/instalador y corre su instalador.
REMOTO=$(cat <<FIN
set -euo pipefail
R=/opt/hermesfar/repo
I=/opt/hermesfar/instalador
[ -d "\$R/.git" ] || git clone --quiet https://github.com/HermesBV/hermesf.ar.git "\$R"
git -C "\$R" fetch --quiet --tags origin
C=\$(git -C "\$R" rev-parse --verify "origin/${REF}^{commit}" 2>/dev/null || git -C "\$R" rev-parse --verify "${REF}^{commit}")
rm -rf "\$I" && mkdir -p "\$I"
git -C "\$R" archive "\$C" deploy | tar -x -C "\$I"
exec bash "\$I/deploy/instalar-version.sh" '${REF}'
FIN
)

echo "Publicando ${REF} en ${HOST} (sudo te va a pedir tu contraseña del VPS)…"
# Va en base64 para que llegue entero sea cual sea el shell del usuario en el VPS.
B64=$(printf '%s' "$REMOTO" | base64 -w0)
ssh -t "$HOST" "sudo bash -c \"\$(echo $B64 | base64 -d)\""
