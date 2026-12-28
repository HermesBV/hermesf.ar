#!/usr/bin/env bash
# Publica una versión de hermesf.ar en el VPS, desde la PC de Hermes (Linux).
#
#   deploy/publicar.sh [rama, tag o commit] [host de ssh]      por omisión: v2 en «h-vps»
#
# Entra por ssh con el usuario de Hermes (fisterra) y corre deploy/instalar-version.sh con sudo: sudo le pide la
# contraseña a Hermes en su terminal, así que nadie publica sin él. La instalación respalda, arma la versión aparte, la prueba y, si
# falla, vuelve sola a la anterior (docs/despliegue/receta.md).
set -euo pipefail

REF="${1:-v2}"
HOST="${2:-${HERMESFAR_HOST:-h-vps}}"
if ! [[ "$REF" =~ ^[A-Za-z0-9._/-]+$ ]]; then echo "La versión «$REF» tiene caracteres raros." >&2; exit 2; fi

echo "Publicando ${REF} en ${HOST} (sudo te va a pedir tu contraseña del VPS)…"
# La primera vez todavía no hay /opt/hermesfar/actual: se usa el script del repo clonado.
ssh -t "$HOST" "sudo bash \"\$(test -d /opt/hermesfar/actual && echo /opt/hermesfar/actual || echo /opt/hermesfar/repo)/deploy/instalar-version.sh\" '$REF'"
