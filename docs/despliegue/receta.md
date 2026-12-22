# hermesf.ar: receta de despliegue

**Última actualización:** 22/12/2026 · **Quién despliega:** Hermes, o quien él diga, con acceso de root al VPS ·
**Tiempo estimado:** preparar el VPS, 40 minutos la primera vez; instalar una versión, 3 a 5 minutos; el cambio de
dominio, 15 minutos más lo que tarde el DNS.

El VPS es el mismo que va a tener ERP-H (Debian 13). **Un solo Caddy, instalado en el sistema, atiende los dos
sitios.** hermesf.ar corre con systemd en `127.0.0.1:4321`, y ERP-H en su contenedor en `127.0.0.1:8765`, sin el Caddy
propio de su `compose`.

Lo que hay en el repo para esto:

| Archivo | Qué es | Dónde va en el VPS |
| --- | --- | --- |
| `deploy/caddy/Caddyfile` | Caddy para hermesf.ar, nuevo.hermesf.ar, www y ERP-H | `/etc/caddy/Caddyfile` |
| `deploy/systemd/hermesfar.service` | El servicio, endurecido (solo escribe en `/var/lib/hermesfar`) | `/etc/systemd/system/` |
| `deploy/systemd/hermesfar-respaldo.{service,timer}` | El respaldo diario a las 4:30 | `/etc/systemd/system/` |
| `deploy/env.ejemplo` | Las variables y los secretos | `/etc/hermesfar/env` |
| `deploy/instalar-version.sh` | Instala una versión: respaldo, armado aparte, cambio atómico, prueba de humo y vuelta atrás sola si falla | se corre desde `/opt/hermesfar/actual/deploy/` |
| `deploy/volver-atras.sh` | Vuelve a la versión previa (y, si se pide, a la base de un respaldo) | ídem |
| `scripts/respaldo.ts` | Copia la base (verificada) y `media/` | lo corre el timer |

## 1. Entornos

| Entorno | Rama | Dónde corre | URL | Quién accede |
| --- | --- | --- | --- | --- |
| Desarrollo | `v2` (después, `main`) | la compu de quien programa (`npm run dev`) | `http://localhost:4321` | quien programa |
| Escenificación | `v2` | el VPS, con el mismo servicio | `https://nuevo.hermesf.ar` | Hermes, para probar antes del cambio |
| Producción | `v2` hasta que Hermes diga mezclar en `main` | el VPS | `https://hermesf.ar` | todos |

Escenificación y producción son **el mismo servicio con dos nombres**: el Caddyfile atiende los dos. Escenificación
existe para probar antes de mover el DNS de hermesf.ar, que hoy apunta a GitHub Pages.

## 2. Requisitos de quien despliega

- SSH como root al VPS (o un usuario con `sudo`).
- Acceso al panel del DNS de **hermesf.ar** (para `nuevo`, el cambio de dominio y la reversión).
- Para ERP-H: su dominio (el de DuckDNS de su guía) y su carpeta `/opt/erp-h`.

## 3. Secretos y configuración

| Variable | Dónde vive | Quién la carga | Notas |
| --- | --- | --- | --- |
| `HERMESFAR_CLAVE` | `/etc/hermesfar/env` (root, `0640`, grupo `hermesfar`) | quien prepara el VPS, una sola vez: `openssl rand -base64 32` | Cifra los secretos TOTP. **Guardala también en el gestor de contraseñas:** sin ella, los respaldos con contraseña y código dejan de servir (las llaves de acceso siguen andando). No se rota sin volver a configurar el respaldo de cada persona |
| `HERMESFAR_ORIGEN` | ídem | ídem | Durante la escenificación, `https://nuevo.hermesf.ar,https://hermesf.ar`; después del cambio, `https://hermesf.ar,https://nuevo.hermesf.ar`. El primero es el de los links de invitación |
| `HERMESFAR_RP_ID` | ídem | ídem | Siempre `hermesf.ar`: así las llaves creadas en `nuevo.` sirven después en `hermesf.ar` |
| `NODE_ENV`, `HOST`, `PORT`, `HERMESFAR_DATOS`, `HERMESFAR_DETRAS_DE_PROXY` | el servicio de systemd | ya están en `hermesfar.service` | No se tocan |

Nada de esto va al repo, que es público. La base (`/var/lib/hermesfar/hermesfar.db`) y los archivos
(`/var/lib/hermesfar/media/`) tampoco.

## 4. Preparar el VPS (una vez)

Como root. Si ERP-H ya está andando con su propio Caddy, primero ver §8.1.

```
# 4.1 Paquetes: Node 24 LTS (Astro 7 pide 22.23 o más; Debian 13 trae uno más viejo), git, curl, pdftotext.
apt update && apt install -y git curl ca-certificates gnupg poppler-utils
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs
node --version            # v24.x

# 4.2 Caddy, del repositorio oficial (https://caddyserver.com/docs/install#debian-ubuntu-raspbian).
apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy

# 4.3 El usuario del servicio y sus carpetas.
useradd --system --home /var/lib/hermesfar --shell /usr/sbin/nologin hermesfar
mkdir -p /opt/hermesfar /var/lib/hermesfar/media /var/backups/hermesfar /etc/hermesfar /var/log/caddy
chown -R hermesfar:hermesfar /var/lib/hermesfar /var/backups/hermesfar
chmod 750 /var/lib/hermesfar /var/backups/hermesfar

# 4.4 El código (la rama v2) y la configuración.
git clone --branch v2 https://github.com/HermesBV/hermesf.ar.git /opt/hermesfar/repo
cp /opt/hermesfar/repo/deploy/env.ejemplo /etc/hermesfar/env
nano /etc/hermesfar/env     # completar HERMESFAR_CLAVE (openssl rand -base64 32) y dejar nuevo.hermesf.ar primero en el ORIGEN
chown root:hermesfar /etc/hermesfar/env && chmod 640 /etc/hermesfar/env
cp /opt/hermesfar/repo/deploy/systemd/hermesfar*.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable hermesfar hermesfar-respaldo.timer

# 4.5 Caddy: el Caddyfile, con el dominio real de ERP-H en lugar de erph.ejemplo.duckdns.org.
cp /opt/hermesfar/repo/deploy/caddy/Caddyfile /etc/caddy/Caddyfile
nano /etc/caddy/Caddyfile   # el dominio de ERP-H; mientras hermesf.ar apunte a GitHub Pages, comentar los bloques hermesf.ar y www (§6)
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy

# 4.6 El cortafuegos (si no estaba por la guía de ERP-H).
apt install -y ufw && ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw --force enable
```

**ERP-H con este Caddy:** en `/opt/erp-h/.env` **no** va `COMPOSE_PROFILES=web` (ese perfil levanta el Caddy propio
de ERP-H, que pelearía por los puertos 80 y 443). ERP-H se levanta con `docker compose up -d` y queda en
`127.0.0.1:8765`, que es lo que este Caddy espera.

## 5. Primera instalación, en nuevo.hermesf.ar

1. **DNS:** un registro `A` de `nuevo.hermesf.ar` a la IP del VPS. Comprobar: `dig +short nuevo.hermesf.ar`.
2. **Instalar la versión:**
   ```
   bash /opt/hermesfar/repo/deploy/instalar-version.sh v2
   ```
   Termina con «Listo: <commit> en el aire» y la prueba de humo en verde. La base nace vacía.
3. **Importar el contenido del sitio viejo** (la biblioteca, el CV, los escritos, las presentaciones, la foto y las
   redirecciones), como el usuario del servicio:
   ```
   cd /opt/hermesfar/actual
   sudo -u hermesfar HERMESFAR_DATOS=/var/lib/hermesfar node scripts/importar-legado.ts
   systemctl restart hermesfar
   ```
   Tiene que decir «553 libros (27 prestados), 22 obras, 5 secciones del CV, 5 páginas.».
4. **La primera cuenta (Hermes):**
   ```
   cd /opt/hermesfar/actual
   sudo -u hermesfar bash -c 'set -a; . /etc/hermesfar/env; HERMESFAR_DATOS=/var/lib/hermesfar node scripts/invitar-admin.ts'
   ```
   Imprime un link de `https://nuevo.hermesf.ar/invitacion/…` que vence en 30 minutos. Hermes lo abre en el teléfono y
   crea su llave. Después, desde **Seguridad**: una segunda llave (la compu) y el respaldo con contraseña y código, e
   imprime los códigos de recuperación.
5. **Verificación en vivo** (§7). Hermes recorre el sitio y el panel en `nuevo.hermesf.ar` y da el OK para el cambio.

## 6. El cambio de dominio (producción)

Con el OK de Hermes. El sitio viejo sigue en el aire hasta el paso 3, y se puede volver a él en minutos (§8.4).

1. **Un día antes:** bajar el TTL de los registros de `hermesf.ar` y `www.hermesf.ar` a 300 segundos.
2. **El origen canónico:** en `/etc/hermesfar/env`, `HERMESFAR_ORIGEN=https://hermesf.ar,https://nuevo.hermesf.ar`, y
   `systemctl restart hermesfar`.
3. **El DNS:** los registros `A` de `hermesf.ar` pasan a la IP del VPS, y `www.hermesf.ar` también (registro `A` o
   `CNAME` a `hermesf.ar`). Con GitHub Pages y dominio propio, los valores de hoy suelen ser las IP de GitHub
   (185.199.108.153, 185.199.109.153, 185.199.110.153 y 185.199.111.153), pero no se comprobaron: **anotar los valores
   reales en el registro de despliegues antes de cambiarlos**. Son la reversión.
4. **Caddy:** descomentar los bloques `hermesf.ar` y `www.hermesf.ar`, `caddy validate --config /etc/caddy/Caddyfile` y
   `systemctl reload caddy`. Caddy saca los certificados solo en uno o dos minutos.
5. **Verificación en vivo** (§7) sobre `https://hermesf.ar`. Las llaves que Hermes creó en `nuevo.` tienen que servir.
6. **GitHub Pages:** recién después de una o dos semanas estable, en el repo, Settings → Pages: quitar el dominio
   propio y despublicar. Hasta entonces la rama `gh-pages` queda como está (es la reversión). `main` no se toca hasta que
   Hermes diga mezclar `v2`.

## 7. Verificación en vivo

- **Humo:** lo corre `instalar-version.sh` solo (`/salud` con el commit nuevo, el inicio, el CV, los escritos, la
  vBiblioteca y el ingreso). A mano:
  ```
  curl -s https://hermesf.ar/salud                    # {"ok":true,"commit":"…"}
  curl -sI https://hermesf.ar/ | grep -iE 'strict-transport|content-security|x-frame'
  curl -sI https://hermesf.ar/pages/cv.html           # 301 a /cv
  curl -sI http://hermesf.ar/                         # 308 a https (Caddy)
  ```
- **Con el navegador:** entrar con la llave, abrir Biblioteca, Préstamos y Contenido; guardar un cambio chico y ver que
  aparece en el sitio; generar una invitación y anularla.
- **Logs:** `journalctl -u hermesfar -n 100` (sin errores nuevos) y `/var/log/caddy/hermesfar.log`.
- **Memoria:** `systemctl status hermesfar` (el tope es 400 MB; lo normal, menos de 150).
- **Período de observación:** 30 minutos después del cambio de dominio; 5 minutos después de una actualización.

## 8. Reversión

Se decide antes de empezar: **si la verificación de §7 falla y no se arregla en 15 minutos, se vuelve atrás.** Decide
quien despliega; en el cambio de dominio, Hermes.

1. **Una versión nueva que no pasa la prueba de humo:** `instalar-version.sh` vuelve sola a la anterior y sale con 1.
   No hay nada que hacer, salvo mirar `journalctl -u hermesfar -n 100` para saber por qué.
2. **Una versión que pasó la prueba pero anda mal:**
   ```
   bash /opt/hermesfar/actual/deploy/volver-atras.sh
   ```
   Vuelve a la versión previa en segundos (las últimas 5 quedan en `/opt/hermesfar/versiones/`).
3. **Si además hay que volver la base** (una migración que rompió algo, o una importación equivocada): elegir el
   respaldo de antes (`ls /var/backups/hermesfar`; `instalar-version.sh` hace uno justo antes de cada instalación) y:
   ```
   bash /opt/hermesfar/actual/deploy/volver-atras.sh --con-base /var/backups/hermesfar/hermesfar-AAAAMMDDTHHMMSSZ
   ```
   La base de ese momento se guarda aparte (`/var/lib/hermesfar/antes-de-volver-…`) por si hay que recuperar algo. Lo
   cargado después del respaldo se pierde: anotarlo en el registro.
4. **Volver al sitio viejo (después del cambio de dominio):** en el DNS, los registros de `hermesf.ar` vuelven a los
   valores anotados en el registro de despliegues (§6.3). Con el TTL en 300 segundos, en unos minutos responde el sitio
   Quarto de siempre. El VPS sigue en `nuevo.hermesf.ar` para arreglar con calma.

### 8.1 Si ERP-H ya andaba con su propio Caddy

```
cd /opt/erp-h
docker compose stop caddy && docker compose rm -f caddy
sed -i '/^COMPOSE_PROFILES=web/d' .env
docker compose up -d
```

y seguir con §4.2. Reversión: volver a poner `COMPOSE_PROFILES=web` en `.env`, `systemctl stop caddy` y
`docker compose up -d`.

## 9. Respaldos

- **Diario**, a las 4:30 (`hermesfar-respaldo.timer`), en `/var/backups/hermesfar/hermesfar-<fecha>/`: la base copiada
  en caliente y verificada (`integrity_check`), y `media/` con enlaces a lo que no cambió (cada respaldo nuevo ocupa
  poco). Se conservan los últimos 14 y el último de cada semana anterior, hasta 8 semanas: unos dos meses.
- **Antes de cada instalación**, uno más (lo hace `instalar-version.sh`).
- **Comprobar que anda:** `systemctl list-timers hermesfar-respaldo.timer` y `journalctl -u hermesfar-respaldo -n 5`.
- **Fuera del VPS:** el VPS puede romperse entero. Una vez por semana, desde la compu de Hermes (PowerShell):
  ```
  scp -r root@<IP del VPS>:/var/backups/hermesfar D:\Respaldos\hermesfar
  ```
  Dónde va la copia de afuera lo decide Hermes (pendiente del plan, §9.8). Además, activar las instantáneas del VPS si
  el proveedor las ofrece.
- **Restaurar en serio** (un VPS nuevo, por ejemplo): preparar el VPS (§4), instalar la versión (§5.2), y
  `volver-atras.sh --con-base <respaldo>` no sirve todavía (no hay versión previa): en su lugar,
  `systemctl stop hermesfar`, copiar `hermesfar.db` y `media/` del respaldo a `/var/lib/hermesfar/`,
  `chown -R hermesfar:hermesfar /var/lib/hermesfar` y `systemctl start hermesfar`. Hace falta la misma
  `HERMESFAR_CLAVE` para que sirvan los respaldos con contraseña y código.
- **Ensayar una restauración** cada tres meses en una carpeta aparte: que la base abra y tenga los libros.

## 10. Lo que se ensayó y lo que no

Ensayado en local el 22/12/2026, con los mismos scripts y en carpetas temporales:

- **La primera instalación, completa:** armado, cambio, prueba de humo y la versión en el aire.
- **Una versión rota a propósito** (todo pedido da 500): la prueba de humo falla en `/salud` y el script vuelve solo a
  la anterior, que sigue respondiendo.
- **La reversión a mano** con `volver-atras.sh --con-base`, que restaura la base y deja la versión previa.
- **El respaldo:** la base verificada con 553 libros, permisos `600`, y el segundo respaldo con los archivos enlazados
  (372 KB en lugar de 30 MB).
- **La rotación:** de 41 respaldos quedan los 14 últimos y uno por semana.
- **Las unidades de systemd:** `systemd-analyze verify` sin observaciones.

**Sin ensayar, porque hace falta el VPS:**

- **El Caddyfile:** no se pudo validar acá, porque se negó la descarga del binario de Caddy. El paso 4.5 lo valida
  antes de cargarlo.
- **El arranque real bajo systemd**, con su endurecimiento.
- **Los certificados y el DNS.**

La primera vez en el VPS, anotar en el registro todo lo que difiera de esta receta.

## 11. Errores conocidos

| Síntoma | Causa | Solución |
| --- | --- | --- |
| El servicio no arranca y el log dice «Falta HERMESFAR_ORIGEN» o «Falta HERMESFAR_CLAVE» | `/etc/hermesfar/env` incompleto o sin permiso de lectura para `hermesfar` | Completarlo; `chown root:hermesfar` y `chmod 640` |
| El teléfono no ofrece la llave en `hermesf.ar` | La llave se creó con otro `HERMESFAR_RP_ID` | Tiene que ser `hermesf.ar` desde el primer día; si no, crear una llave nueva |
| Los links de invitación salen con el dominio equivocado | El primer origen de `HERMESFAR_ORIGEN` | Ponerlo primero y reiniciar (§6.2) |
| `npm ci` se queja de scripts de instalación no aprobados | Un npm nuevo que pide aprobar `better-sqlite3` y `sharp` | `cd` a la versión y `npm install-scripts approve better-sqlite3 sharp`, o usar el npm que trae Node 24 |
| Subir un PDF da «El pedido es demasiado grande» | Pasa de 45 MB | Achicarlo (o subir el tope en el middleware y en el Caddyfile, los dos) |
| Un escrito nuevo no muestra los minutos de lectura | Falta `pdftotext` | `apt install poppler-utils` y volver a subir el archivo |
| Caddy no saca el certificado | El DNS todavía no apunta al VPS, o los puertos 80 y 443 están cerrados en el firewall del proveedor | `dig +short hermesf.ar`, el panel del proveedor y `journalctl -u caddy -n 50` |
| ERP-H no abre después de instalar este Caddy | Su contenedor no está corriendo o sigue con su Caddy propio | `docker compose ps` en `/opt/erp-h`; §8.1 |
