# hermesf.ar: el respaldo en la nube

Además del respaldo diario en el VPS (receta §9), todos los días a las 5:30 se sube una copia a una carpeta del Google
Drive de Hermes. **Sale cifrada del VPS:** en Drive solo hay archivos ilegibles, y sin la contraseña del repositorio
no se puede abrir nada, ni siquiera desde la cuenta de Google.

- **restic** guarda instantáneas, cifra todo con la contraseña del repositorio, deduplica (lo que no cambió no se vuelve
  a subir) y aplica la retención: se conservan 14 días, 8 semanas y 12 meses.
- **rclone** es el que habla con Drive: restic lo usa por debajo.
- **El script:** `deploy/nube.sh`, que corre `hermesfar-nube.timer`. Si falla, llega la alerta «Falló
  hermesfar-nube.service».
- **La vigilancia** (cada 5 minutos) lo mira también:
  - configurado y sin subir hace más de 3 días: un error, que se repite una vez por día mientras siga así;
  - sin configurar: un aviso por semana.

  Lo sabe por el estado que deja `nube.sh` en `/var/lib/hermesfar-nube/estado`, legible por todos y sin secretos:
  `ok` o `sin-configurar`, con la fecha.

## Por qué restic con rclone

- **rclone crypt solo** cifra archivo por archivo, pero copia el estado de hoy: no guarda historia. Un archivo roto o
  borrado en el VPS se rompe o se borra también en Drive en la copia siguiente. restic guarda instantáneas: se puede
  volver al martes pasado.
- **Backblaze B2** es mejor almacenamiento que Drive: una API pensada para esto, y la opción de que nada se pueda borrar
  durante un plazo. Pero es otra cuenta, con tarjeta. Drive ya está, y restic hace lo mismo con los dos: si algún día
  conviene B2, se cambia el repositorio y se copian las instantáneas (`restic copy`).

## Lo que vive en el VPS, y quién lo puede leer

Todo en `/etc/hermesfar/nube/`, solo para root (carpeta `0700`, archivos `0600`):

| Archivo | Qué es |
| --- | --- |
| `env` | La configuración (a partir de `deploy/nube.env.ejemplo`) |
| `clave-restic` | La contraseña del repositorio. **También en Bitwarden: sin ella no se restaura nada** |
| `rclone.conf` | La conexión con Drive (el token) |

`hermesfar-nube.service` corre como root, pero solo con el permiso de leer, y escribe únicamente en esa carpeta y en su
caché. El sitio corre con otro usuario (`hermesfar`) y no puede leer ni la contraseña ni el token. Así, alguien que
entrara por el sitio no podría borrar lo que está en Drive.

El token tiene el permiso `drive.file`: rclone ve solo los archivos que creó él, no el resto del Drive de Hermes.

## Configurarlo (una vez)

En el VPS (`ssh h-vps`), con el sitio ya publicado (§5 de la receta: la publicación instala el timer).

**1. Los programas.** Debian 13 trae restic 0.18 y rclone 1.60:

```
sudo apt install -y restic rclone
sudo mkdir -p /etc/hermesfar/nube && sudo chmod 700 /etc/hermesfar/nube
```

**2. Conectar Drive.** El VPS no tiene navegador: rclone pide autorizar desde la PC de Hermes y pegar lo que devuelve.

```
sudo rclone config --config /etc/hermesfar/nube/rclone.conf
```

Las respuestas, en orden:

1. `n` (un remoto nuevo); nombre: `drive`.
2. El tipo: `drive` (Google Drive).
3. `client_id` y `client_secret`: vacíos (Enter).
4. `scope`: **`drive.file`** (el que dice «Access to files created by rclone only»).
5. `service_account_file`: vacío; «Edit advanced config?»: `n`.
6. «Use web browser to automatically authenticate?»: **`n`**. rclone muestra un comando `rclone authorize "drive" "…"`.
7. **En la PC de Hermes**, con rclone instalado (`sudo apt install rclone`), correr ese comando tal cual. Se abre el
   navegador: entrar con la cuenta de Google y aceptar. La terminal de la PC imprime un token (un bloque entre llaves).
8. Pegar ese token en el VPS, en `config_token>`.
9. «Configure this as a Shared Drive?»: `n`; después `y` para guardar y `q` para salir.

Probar: `sudo rclone --config /etc/hermesfar/nube/rclone.conf lsd drive:` (sin error; puede no listar nada).

**3. La contraseña y el repositorio.**

```
sudo cp /opt/hermesfar/actual/deploy/nube.env.ejemplo /etc/hermesfar/nube/env
sudo chmod 600 /etc/hermesfar/nube/env
openssl rand -base64 30 | sudo tee /etc/hermesfar/nube/clave-restic > /dev/null
sudo chmod 600 /etc/hermesfar/nube/clave-restic
sudo cat /etc/hermesfar/nube/clave-restic        # copiarla a Bitwarden AHORA
sudo bash -c 'set -a; . /etc/hermesfar/nube/env; bash /opt/hermesfar/actual/deploy/nube.sh --iniciar'
```

`--iniciar` crea la carpeta `respaldos/hermesf.ar` en Drive, con el repositorio cifrado adentro.

**4. La primera subida**, sin esperar al timer:

```
sudo systemctl start hermesfar-nube.service
journalctl -u hermesfar-nube -n 20               # termina con «Listo: 1 instantáneas en la nube.»
systemctl list-timers hermesfar-nube.timer       # la próxima, mañana a las 5:30
```

Mientras no esté configurado, el timer corre igual y no hace nada: dice «La nube no está configurada» y termina bien.
La vigilancia lo recuerda con un aviso por semana.

## Ver lo que hay y restaurar

Las instantáneas:

```
sudo bash -c 'set -a; . /etc/hermesfar/nube/env; bash /opt/hermesfar/actual/deploy/nube.sh --ver'
```

**Restaurar en el VPS** (la última instantánea, o una por su ID, en una carpeta aparte):

```
sudo bash -c 'set -a; . /etc/hermesfar/nube/env; bash /opt/hermesfar/actual/deploy/nube.sh --restaurar /var/tmp/de-la-nube'
sudo ls /var/tmp/de-la-nube/var/backups/hermesfar/   # los respaldos de esa fecha: hermesfar-AAAAMMDDTHHMMSSZ/
```

Cada carpeta tiene `hermesfar.db` y `media/`. Para ponerla en el sitio, los pasos de «Restaurar en un VPS nuevo» de la
receta (§9): detener el servicio, copiar, `chown`, arrancar. Hace falta la misma `HERMESFAR_CLAVE`.

**Si se perdió el VPS entero**, desde cualquier compu con restic y rclone (la PC de Hermes):

1. Conectar Drive con `rclone config`, como en el paso 2 (en la PC, «Use web browser» puede ser `y`). El scope tiene
   que ser `drive.file` con el cliente de rclone de siempre (`client_id` vacío): así ve lo que subió el VPS.
2. Restaurar, con la contraseña de Bitwarden:
   ```
   restic -r rclone:drive:respaldos/hermesf.ar snapshots
   restic -r rclone:drive:respaldos/hermesf.ar restore latest --target ~/de-la-nube
   ```

**Sin rclone:** en drive.google.com, descargar la carpeta `respaldos/hermesf.ar` entera, y
`restic -r <la carpeta descargada> restore latest --target ~/de-la-nube`.

## Lo que se ensayó

En local (28/12/2026), con restic 0.18.1 y rclone 1.60.1, contra un remoto falso de rclone (una carpeta en lugar de
Drive): `tests/nube.test.ts`.

- **Sin configurar**, no sube nada y termina bien.
- **Sin el repositorio creado**, falla y dice qué falta.
- **Crear, subir y lo cifrado:** en el remoto no aparece ningún texto de la base ni de `media/`.
- **La segunda subida deduplica:** casi no suma.
- **Restaurar:** la base restaurada abre y tiene sus libros.
- **Con otra contraseña** no se lee nada.
- **La retención y la verificación** funcionan.
- **El estado para la vigilancia:** `sin-configurar` u `ok`; una subida que falla no lo toca.
- **La vigilancia** (`tests/vigilar.test.ts`): el aviso semanal sin configurar, nada si está al día, y el error diario
  a los 3 días sin subir.

Sin ensayar, porque hacen falta el VPS y la cuenta de Hermes: Drive de verdad, el flujo de `rclone authorize` y la
unidad de systemd con su endurecimiento. **Ensayar una restauración cada tres meses**, en una carpeta aparte: que la
base abra y tenga los libros.

## Si falla

| Síntoma | Causa | Solución |
| --- | --- | --- |
| «No se puede abrir el repositorio» | Falta `--iniciar`, la contraseña no es la del repositorio, o el token no sirve | `journalctl -u hermesfar-nube -n 30` muestra el error de restic |
| El error dice `invalid_grant` o `token expired` | Se revocó el acceso de rclone en la cuenta de Google, o se cambió la contraseña de Google | `sudo rclone config reconnect drive: --config /etc/hermesfar/nube/rclone.conf` y el mismo paso de `rclone authorize` |
| «storageQuotaExceeded» | Drive lleno | Liberar espacio. Lo que borra la retención va a la papelera de Drive, y vaciarla también libera |
| La base restaurada pide otra clave para los respaldos con contraseña y código | La `HERMESFAR_CLAVE` no es la de antes | La de Bitwarden |

**Una advertencia:** con root en el VPS, alguien podría borrar las instantáneas de Drive con la contraseña y el token
que están ahí. Lo que borra rclone va a la papelera de Drive, que lo guarda 30 días. Si algún día hace falta más
(copias que nadie pueda borrar), B2 con bloqueo de objetos.

## Para ERP-H

El mismo script sirve: otro repositorio, otra contraseña y su propia carpeta de origen, con la misma conexión a Drive.
**Ya está armado en el repo de ERP-H:** su `deploy/systemd/erph-nube.{service,timer}` y `deploy/nube.env.ejemplo`, y los
pasos en su `DESPLIEGUE.md`, §12. La vigilancia de hermesf.ar lo mira con `HERMESFAR_NUBE_OTROS`. Lo de abajo explica
qué hace:

1. `/etc/erp-h/nube/env` (root, `0600`):
   ```
   HERMESFAR_NUBE_REPO=rclone:drive:respaldos/erp-h
   HERMESFAR_NUBE_ORIGEN=/var/backups/erp-h
   HERMESFAR_NUBE_ETIQUETA=erp-h
   HERMESFAR_NUBE_ESTADO=/var/lib/erph-nube/estado
   RESTIC_PASSWORD_FILE=/etc/erp-h/nube/clave-restic
   RCLONE_CONFIG=/etc/hermesfar/nube/rclone.conf
   ```
   Y su contraseña en `/etc/erp-h/nube/clave-restic`, también en Bitwarden.
2. Una copia de `deploy/systemd/hermesfar-nube.service` como `/etc/systemd/system/erph-nube.service`, con
   `EnvironmentFile=-/etc/erp-h/nube/env` y `ReadWritePaths=/etc/hermesfar/nube /etc/erp-h/nube`, y `erph-nube` en
   lugar de `hermesfar-nube` en `CacheDirectory`, `StateDirectory` y las rutas de `Environment`. El estado propio
   (`HERMESFAR_NUBE_ESTADO`) importa: si no, pisaría el de hermesf.ar. También una copia del timer,
   `erph-nube.timer`, a otra hora (por ejemplo, 6:00).
3. `--iniciar` con ese entorno, `sudo systemctl enable --now erph-nube.timer` y la primera subida, como arriba.

Lo que ERP-H tiene que dejar en `/var/backups/erp-h` (su propio respaldo local, por ejemplo un `pg_dump` diario) es
de su receta.
