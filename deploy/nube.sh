#!/usr/bin/env bash
# El respaldo fuera del VPS: sube los respaldos locales a la nube (el Google Drive de Hermes), cifrados en el VPS antes
# de salir, con restic (instantáneas, deduplicación, retención) y rclone (el acceso a Drive). Guía:
# docs/respaldo-nube.md.
#
#   deploy/nube.sh                          sube una instantánea nueva y aplica la retención (lo corre el timer)
#   deploy/nube.sh --iniciar                crea el repositorio cifrado (una sola vez)
#   deploy/nube.sh --ver                    lista las instantáneas
#   deploy/nube.sh --restaurar <carpeta> [instantánea]
#                                           baja una instantánea (por omisión, la última) a esa carpeta
#
# La configuración, en el entorno (hermesfar-nube.service la lee de /etc/hermesfar/nube/env, root 0600):
# - HERMESFAR_NUBE_REPO: el repositorio de restic, por ejemplo rclone:drive:respaldos/hermesf.ar. Sin él, no hace
#   nada y sale bien (la nube todavía no está configurada).
# - RESTIC_PASSWORD_FILE: el archivo con la contraseña del repositorio. Hermes la guarda en Bitwarden: sin ella no se
#   puede restaurar.
# - RCLONE_CONFIG: la configuración de rclone, con el token de Drive.
# - HERMESFAR_NUBE_ORIGEN: lo que se sube (por omisión, /var/backups/hermesfar).
# - HERMESFAR_NUBE_ETIQUETA: la etiqueta de las instantáneas (por omisión, hermesfar).
# - HERMESFAR_NUBE_RETENCION: qué instantáneas se conservan (por omisión, las de 14 días, 8 semanas y 12 meses).
# - HERMESFAR_NUBE_ESTADO: dónde deja su estado para la vigilancia (por omisión, /var/lib/hermesfar-nube/estado):
#   {"estado":"ok"|"sin-configurar","cuando":"…"}, legible por todos, sin secretos. scripts/vigilar.ts lo lee.
#
# Para ERP-H: el mismo script, con su propio archivo de entorno (otro repositorio, otra contraseña y su ORIGEN).
set -euo pipefail

REPO="${HERMESFAR_NUBE_REPO:-}"
ORIGEN="${HERMESFAR_NUBE_ORIGEN:-/var/backups/hermesfar}"
ETIQUETA="${HERMESFAR_NUBE_ETIQUETA:-hermesfar}"
RETENCION="${HERMESFAR_NUBE_RETENCION:---keep-daily 14 --keep-weekly 8 --keep-monthly 12}"
RESTIC="${HERMESFAR_RESTIC:-restic}"
ESTADO="${HERMESFAR_NUBE_ESTADO:-/var/lib/hermesfar-nube/estado}"

# El estado para la vigilancia. Si no se puede escribir, no corta el respaldo: la vigilancia lo va a notar igual.
anotar_estado() {
	mkdir -p "$(dirname "$ESTADO")" 2>/dev/null
	{ printf '{"estado":"%s","cuando":"%s"}\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$ESTADO.nuevo" \
		&& chmod 644 "$ESTADO.nuevo" && mv -f "$ESTADO.nuevo" "$ESTADO"; } 2>/dev/null \
		|| echo "Ojo: no se pudo anotar el estado en ${ESTADO}." >&2
}

if [ -z "$REPO" ]; then
	echo "La nube no está configurada (falta HERMESFAR_NUBE_REPO): no se sube nada. Ver docs/respaldo-nube.md."
	[ -z "${1:-}" ] && anotar_estado sin-configurar
	exit 0
fi
if [ -z "${RESTIC_PASSWORD_FILE:-}${RESTIC_PASSWORD:-}" ]; then
	echo "Falta RESTIC_PASSWORD_FILE: sin la contraseña no se puede cifrar ni restaurar." >&2
	exit 1
fi
export RESTIC_REPOSITORY="$REPO"

case "${1:-}" in
	--iniciar)
		"$RESTIC" init
		echo "Repositorio creado en ${REPO}. Guardá la contraseña en Bitwarden: sin ella no se puede restaurar."
		exit 0
		;;
	--ver)
		exec "$RESTIC" snapshots --tag "$ETIQUETA"
		;;
	--restaurar)
		DESTINO="${2:?Falta la carpeta donde restaurar}"
		INSTANTANEA="${3:-latest}"
		mkdir -p "$DESTINO"
		"$RESTIC" restore "$INSTANTANEA" --tag "$ETIQUETA" --target "$DESTINO"
		echo "Restaurado en ${DESTINO}${ORIGEN} (los respaldos de esa fecha, cada uno con su hermesfar.db y media/)."
		exit 0
		;;
	"") ;;
	*) echo "Uso: deploy/nube.sh [--iniciar | --ver | --restaurar <carpeta> [instantánea]]" >&2; exit 2 ;;
esac

[ -d "$ORIGEN" ] || { echo "No existe ${ORIGEN}: no hay nada que subir." >&2; exit 1; }
ls "$ORIGEN"/*/ >/dev/null 2>&1 || { echo "${ORIGEN} está vacío: el respaldo diario no corrió." >&2; exit 1; }

if ! "$RESTIC" cat config >/dev/null 2>&1; then
	echo "No se puede abrir el repositorio ${REPO}: ¿falta crearlo (--iniciar), la contraseña o el token de Drive?" >&2
	"$RESTIC" cat config >/dev/null
	exit 1
fi

# Un candado viejo (de una corrida cortada) trabaría todo; unlock solo saca los que ya no tienen dueño.
"$RESTIC" unlock --quiet

echo "== Subir ${ORIGEN}"
"$RESTIC" backup --quiet --tag "$ETIQUETA" "$ORIGEN"

echo "== Retención: ${RETENCION}"
# shellcheck disable=SC2086 # RETENCION son varias opciones
"$RESTIC" forget --quiet --tag "$ETIQUETA" --group-by host,tags $RETENCION --prune

# Los domingos, además, se verifica el repositorio y una parte de los datos (que lo subido se pueda leer).
if [ "$(date +%u)" = 7 ] || [ -n "${HERMESFAR_NUBE_VERIFICAR:-}" ]; then
	echo "== Verificación"
	"$RESTIC" check --quiet --read-data-subset 10%
fi

anotar_estado ok
echo "Listo: $("$RESTIC" snapshots --tag "$ETIQUETA" --json | grep -o '"short_id"' | wc -l) instantáneas en la nube."
