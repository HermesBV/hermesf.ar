# hermesf.ar: receta de despliegue

**Última actualización:** 28/12/2026 · **Quién despliega:** Hermes, desde su PC Linux · **Tiempo estimado:** preparar
el VPS, unos 45 minutos la primera vez; publicar una versión, 3 a 5 minutos.

**Dónde:** el VPS **h-vps**, de Vultr en Santiago, creado el 28/12/2026 (plan `vc2-1c-1gb`: Debian 13, 1 vCPU, 1 GB de
memoria y 25 GB de disco, con el swap de 2,3 GB que trae Vultr, §4.0), el mismo que va a tener ERP-H. Su IP no va en el
repo. **Un solo Caddy, instalado en el sistema, atiende los dos sitios.** hermesf.ar corre con systemd en
`127.0.0.1:4321`, y ERP-H en su contenedor en `127.0.0.1:8765`, sin el Caddy propio de su `compose`.

**Cómo se entra:** Hermes entra por ssh con su usuario `fisterra` (lo eligió él al crear el VPS), que tiene `sudo` con
contraseña. El usuario del servicio es otro, `hermesfar`. Root no entra por ssh. **Todos los comandos de esta receta van
con `sudo`**; ninguno supone ser root. En la PC de Hermes, el atajo de ssh es `h-vps`, el nombre del servidor en Vultr, y
es el único (en `~/.ssh/config`, §2). El atajo no usa el agente de llaves de GNOME (`IdentityAgent none`): la frase de la
llave se pide en la terminal.

Lo que hay en el repo para esto:

| Archivo | Qué es | Dónde va |
| --- | --- | --- |
| `deploy/publicar.sh` | Publica una versión desde la PC: entra a `h-vps` y corre con sudo el instalador de esa versión | se corre en la PC |
| `deploy/volver.sh` | Vuelve a la versión anterior desde la PC | se corre en la PC |
| `deploy/bajar-respaldos.sh` | Baja los respaldos a la PC (la copia fuera del VPS) | se corre en la PC |
| `deploy/instalar-version.sh` | Respalda, arma la versión aparte, la cambia de forma atómica, pone sus unidades de systemd, la prueba y, si falla, vuelve sola a la anterior | en el VPS, `/opt/hermesfar/instalador/deploy/` (lo pone `publicar.sh`) |
| `deploy/unidades.sh` | Deja las unidades de systemd iguales a las de una versión (lo usan la instalación y las vueltas atrás) | ídem |
| `deploy/volver-atras.sh` | Vuelve a la versión previa, con sus unidades (y, si se pide, a la base de un respaldo) | en el VPS, `/opt/hermesfar/actual/deploy/` |
| `deploy/nube.sh` | Sube los respaldos al Drive de Hermes, cifrados (restic y rclone) | ídem; guía: `docs/respaldo-nube.md` |
| `deploy/caddy/Caddyfile` | Caddy para hermesf.ar y www, listo para copiar; la vBiblioteca en su subdominio y ERP-H, comentados | `/etc/caddy/Caddyfile` |
| `deploy/systemd/hermesfar.service` | El sitio, endurecido (solo escribe en `/var/lib/hermesfar`) | `/etc/systemd/system/` |
| `deploy/systemd/hermesfar-respaldo.{service,timer}` | El respaldo diario, a las 4:30 | ídem |
| `deploy/systemd/hermesfar-informes.{service,timer}` | El scraper de los informes del IIEP, el 8 de cada mes | ídem |
| `deploy/systemd/hermesfar-nube.{service,timer}` | El respaldo en la nube, a las 5:30 | ídem |
| `deploy/systemd/hermesfar-vigilar.{service,timer}` | La vigilancia, cada 5 minutos | ídem |
| `deploy/systemd/hermesfar-alerta@.service` | Avisa a Hermes cuando cualquiera de las anteriores falla | ídem |
| `deploy/env.ejemplo` | Las variables, los secretos y los canales de las alertas | `/etc/hermesfar/env` |
| `deploy/nube.env.ejemplo` | La configuración del respaldo en la nube | `/etc/hermesfar/nube/env` |

Las unidades de systemd las pone la publicación: `instalar-version.sh` copia las que cambiaron, hace `daemon-reload`,
habilita y arranca los timers nuevos y reinicia los que cambiaron. Volver a una versión deja sus unidades.

## 1. Entornos

| Entorno | Rama | Dónde corre | URL |
| --- | --- | --- | --- |
| Desarrollo | `v2` (después, `main`) | la PC (`npm run dev`) | `http://localhost:4321` |
| Producción | `v2` hasta que Hermes diga mezclar en `main` | el VPS | `https://hermesf.ar`; la vBiblioteca, en `https://viblio.hermesf.ar` (§4.8) |

**El sitio viejo** (Quarto) sigue en `https://hermesbv.github.io/hermesf.ar/` y no se toca. **`hermesf.ar` todavía no
está registrado** (al 28/12/2026, NIC Argentina no lo tiene): no hay un sitio anterior en ese dominio que reemplazar.

## 2. Requisitos

- **El dominio:** Hermes registra `hermesf.ar` en NIC Argentina (https://nic.ar) y delega el DNS en Vultr:
  `ns1.vultr.com` y `ns2.vultr.com`. La delegación puede tardar unas horas.
- **El DNS en Vultr** (panel de Vultr → Network → DNS → agregar el dominio `hermesf.ar`), con registros `A` a la IP
  del VPS para `hermesf.ar`, `www` y `viblio` (la vBiblioteca, §4.8).
- **El acceso:** la PC Linux de Hermes con su llave ssh cargada en el usuario `fisterra` del VPS, y en `~/.ssh/config`:
  ```
  Host h-vps
      HostName <IP del VPS>
      User fisterra
      IdentityAgent none
  ```
  `IdentityAgent none` deja de lado el agente de llaves de GNOME, que se colgaba esperando su ventana: la frase de la
  llave se pide en la terminal, en cada conexión.
- **Para ERP-H:** su dominio y su carpeta `/opt/erp-h`.

## 3. Secretos y configuración

Todo vive en `/etc/hermesfar/env` (root, `0640`, grupo `hermesfar`), a partir de `deploy/env.ejemplo`. Nada de esto va
al repo, que es público; la base (`/var/lib/hermesfar/hermesfar.db`) y los archivos (`/var/lib/hermesfar/media/`)
tampoco. El respaldo en la nube tiene su propio archivo, solo para root: `/etc/hermesfar/nube/env`
(`docs/respaldo-nube.md`).

| Variable | Qué es | Notas |
| --- | --- | --- |
| `HERMESFAR_CLAVE` | Cifra los secretos TOTP | `openssl rand -base64 32`, una sola vez. **Guardala también en el gestor de contraseñas:** sin ella, los respaldos con contraseña y código dejan de servir (las llaves de acceso siguen andando) |
| `HERMESFAR_ORIGEN` | El origen del sitio (el de los links de invitación) | `https://hermesf.ar` |
| `HERMESFAR_RP_ID` | El dominio de las llaves de acceso | Siempre `hermesf.ar` |
| `HERMESFAR_VBIBLIO_HOST` | La vBiblioteca en su subdominio | `viblio.hermesf.ar`, cuando estén el DNS y Caddy (§4.8) |
| `HERMESFAR_ALERTAS` y las de cada canal | Las alertas por Telegram, email o Signal | Vacía hasta que Hermes elija un canal: sin canal no hay error. La guía: `docs/alertas.md` |
| `NODE_ENV`, `HOST`, `PORT`, `HERMESFAR_DATOS`, `HERMESFAR_DETRAS_DE_PROXY` | Las pone cada unidad de systemd | No se tocan |

## 4. Preparar el VPS (una vez)

En el VPS (`ssh h-vps`). Si ERP-H ya está andando con su propio Caddy, primero ver §8.5.

```
# 4.0 Swap: con 1 GB de memoria, armar una versión (npm ci y el build) puede quedarse corto.
# Vultr ya trae un /swapfile de 2,3 GB activo, con su línea en /etc/fstab: primero mirar.
swapon --show             # si muestra /swapfile (o cualquier swap), no hay nada que hacer: seguir con 4.1
# Solo si no mostró nada:
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h                   # tiene que mostrar el swap (2,0 o 2,3 Gi)

# 4.1 Paquetes: Node 24 LTS (Astro 7 pide 22.23 o más; Debian 13 trae uno más viejo), git, curl y pdftotext.
sudo apt update && sudo apt install -y git curl ca-certificates gnupg poppler-utils
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash -
sudo apt install -y nodejs
node --version            # v24.x

# 4.2 Caddy, del repositorio oficial (https://caddyserver.com/docs/install#debian-ubuntu-raspbian).
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy

# 4.3 El usuario del servicio y sus carpetas.
sudo useradd --system --home /var/lib/hermesfar --shell /usr/sbin/nologin hermesfar
sudo mkdir -p /opt/hermesfar /var/lib/hermesfar/media /var/backups/hermesfar /etc/hermesfar /var/log/caddy
sudo chown -R hermesfar:hermesfar /var/lib/hermesfar /var/backups/hermesfar
sudo chmod 750 /var/lib/hermesfar /var/backups/hermesfar
sudo chown -R caddy:caddy /var/log/caddy          # los logs de Caddy son del usuario caddy

# 4.4 El código (la rama v2) y la configuración.
sudo git clone --branch v2 https://github.com/HermesBV/hermesf.ar.git /opt/hermesfar/repo
sudo cp /opt/hermesfar/repo/deploy/env.ejemplo /etc/hermesfar/env
sudo chown root:hermesfar /etc/hermesfar/env && sudo chmod 640 /etc/hermesfar/env
CLAVE=$(openssl rand -base64 32)                  # guardala también en Bitwarden
sudo sed -i "s|^HERMESFAR_CLAVE=.*|HERMESFAR_CLAVE=$CLAVE|" /etc/hermesfar/env
sudo grep -c '^HERMESFAR_CLAVE=.\{44\}$' /etc/hermesfar/env   # 1
# El origen ya viene en https://hermesf.ar y las alertas, vacías hasta que Hermes elija un canal (docs/alertas.md).
# Las unidades de systemd las pone deploy/publicar.sh (§5).

# 4.5 Caddy: el Caddyfile viene listo (hermesf.ar y www). ERP-H y la vBiblioteca en su subdominio están comentados:
#     se activan sacando los # de su bloque (ERP-H, con su dominio real; la vBiblioteca, en §4.8).
sudo cp /opt/hermesfar/repo/deploy/caddy/Caddyfile /etc/caddy/Caddyfile
sudo -u caddy caddy validate --config /etc/caddy/Caddyfile   # como caddy: validado como root, deja logs de root
sudo systemctl restart caddy

# 4.6 El cortafuegos (si no estaba por la guía de ERP-H; en Vultr, además, el firewall del panel con 22, 80 y 443).
sudo apt install -y ufw && sudo ufw allow 22 && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw --force enable

# 4.7 Que Hermes pueda bajar los respaldos a su PC (§9): una sola regla de sudo, de solo lectura.
echo 'fisterra ALL=(root) NOPASSWD: /usr/bin/tar -C /var/backups -cf - hermesfar' | sudo tee /etc/sudoers.d/hermesfar-respaldos
sudo chmod 440 /etc/sudoers.d/hermesfar-respaldos && sudo visudo -c
```

**4.8 La vBiblioteca en `viblio.hermesf.ar`** (cuando se quiera; hasta entonces vive en `hermesf.ar/vbiblioteca`).
Ahí se ve en la raíz (`viblio.hermesf.ar/12` es un libro), `hermesf.ar/vbiblioteca` redirige con un 301 y los links del
sitio apuntan al subdominio. No tiene sesión: el panel y el ingreso siguen en hermesf.ar, y las llaves de acceso no
cambian.

1. En Vultr (Network → DNS → `hermesf.ar`), un registro `A`: `viblio` → la IP del VPS. Comprobar desde la PC:
   `dig +short viblio.hermesf.ar`.
2. En el VPS, el bloque de Caddy y la variable. El Caddyfile del repo trae el bloque comentado: se copia de nuevo (si
   `/etc/caddy/Caddyfile` tiene algo propio, como ERP-H ya activado, sumar el bloque a mano en lugar de copiar):
   ```
   sudo cp /opt/hermesfar/actual/deploy/caddy/Caddyfile /etc/caddy/Caddyfile
   sudo sed -i 's/^# viblio.hermesf.ar {/viblio.hermesf.ar {/; s/^# \timport hermesfar$/\timport hermesfar/; /^viblio.hermesf.ar {/,/^# }/ s/^# }/}/' /etc/caddy/Caddyfile
   sudo grep -A2 '^viblio' /etc/caddy/Caddyfile        # viblio.hermesf.ar { import hermesfar }
   sudo -u caddy caddy validate --config /etc/caddy/Caddyfile && sudo systemctl restart caddy
   sudo grep -q '^HERMESFAR_VBIBLIO_HOST=' /etc/hermesfar/env || echo 'HERMESFAR_VBIBLIO_HOST=viblio.hermesf.ar' | sudo tee -a /etc/hermesfar/env
   sudo systemctl restart hermesfar
   ```
3. Probar: `curl -sI https://hermesf.ar/vbiblioteca` (301 a `https://viblio.hermesf.ar/`) y abrir el subdominio.

Para volver atrás: un `#` delante de `HERMESFAR_VBIBLIO_HOST` en `/etc/hermesfar/env` y reiniciar. Ojo: los
navegadores recuerdan un 301, así que conviene no cambiarle el nombre al subdominio después.

**Caddy y sus cambios:** la API de administración de Caddy está cerrada (`admin off`), así que después de cambiar el
Caddyfile va `sudo systemctl restart caddy`; `reload` no anda.

**El espacio para archivos:** los archivos subidos tienen un cupo total, de 2 GB por omisión
(`HERMESFAR_MEDIA_CUOTA_MB` en `/etc/hermesfar/env`). Las subidas grandes se atienden de a una.

**4.9 El respaldo en la nube:** `docs/respaldo-nube.md` (los programas, conectar Drive, la contraseña en Bitwarden).

**4.10 ERP-H en `erp.hermesf.ar`** (cuando se quiera). ERP-H corre en este mismo VPS como el servicio `erph`, y solo
entra Hermes con su sesión de hermesf.ar: la puerta es de este sitio.

- En erp.hermesf.ar, hermesf.ar atiende solo `/hf-acceso/…`: la entrada con el pase y la verificación que hace Caddy
  (`forward_auth`) en cada pedido.
- Entrar: `hermesf.ar/acceso/erp`, o el botón **ERP-H** del panel, que solo ve quien tiene el permiso (el rol admin).
- Salir de la web corta ERP-H en el acto.
- La puerta se prende con `HERMESFAR_ERP_HOST=erp.hermesf.ar` en `/etc/hermesfar/env`; el bloque de Caddy viene
  comentado en el Caddyfile.

**La receta entera, en orden, está en el repo de ERP-H: `DESPLIEGUE.md`.** Cubre la deploy key, el usuario, la mudanza
única de los datos, el secreto entre Caddy y ERP-H, el DNS (`A erp`), Google Calendar, el bot de Telegram y los
respaldos. Lo que toca de hermesf.ar es su §8.

**La memoria:** el plan es de 1 GB, y el swap de §4.0 cubre los picos del armado. **Si un armado se queda sin memoria**
(`instalar-version.sh` corta en `npm ci` o en el build, o `journalctl -k` muestra «Out of memory»), se pasa al plan de
2 GB desde el panel de Vultr (Settings → Change Plan). Se cambia sin reinstalar: el VPS se reinicia, y el sitio y ERP-H
vuelven solos.

**ERP-H con este Caddy:** en `/opt/erp-h/.env` **no** va `COMPOSE_PROFILES=web` (ese perfil levanta el Caddy propio
de ERP-H, que pelearía por los puertos 80 y 443). ERP-H se levanta con `docker compose up -d` y queda en
`127.0.0.1:8765`, que es lo que este Caddy espera.

## 5. Primera instalación

1. **El DNS:** con el dominio delegado en Vultr (§2), comprobar desde la PC: `dig +short hermesf.ar` da la IP del VPS.
2. **Publicar**, desde la PC, en la carpeta del repo y con la rama al día:
   ```
   git pull
   deploy/publicar.sh v2
   ```
   sudo pide la contraseña de Hermes. La publicación pone las unidades de systemd (y habilita los timers) y termina con
   «Listo: <commit> en el aire» y la prueba de humo en verde. La base nace vacía.
3. **Migrar el sitio viejo (una sola vez) y traer los informes nuevos**, en el VPS:
   ```
   ssh h-vps
   sudo systemctl start hermesfar-respaldo.service      # un respaldo justo antes, para la vuelta atrás
   sudo ls /var/backups/hermesfar | tail -1             # anotar su nombre: hermesfar-AAAAMMDDTHHMMSSZ
   cd /opt/hermesfar/actual
   sudo -u hermesfar HERMESFAR_DATOS=/var/lib/hermesfar node scripts/migrar-legado.ts
   sudo -u hermesfar bash -c 'set -a; . /etc/hermesfar/env; HERMESFAR_DATOS=/var/lib/hermesfar node scripts/informes.ts'
   ```
   - **La migración** trae los 553 libros de `legado/bds/Biblioteca.csv` con sus 27 préstamos (sin nombre: el sitio
     viejo no lo tenía), el género de cada libro (`legado/bds/generos.csv`), el CV (con la consultoría en Ch'aska), los
     escritos, los informes del 1 al 16, las presentaciones, la foto, los textos y las redirecciones. Tiene que decir
     «Migrado: 553 libros (27 prestados), 22 obras nuevas (de 22), 5 secciones del CV, 5 páginas, N libros con
     género.», con N igual a las filas de `generos.csv`.
   - **Repetirla no duplica nada:** la segunda vez dice «El legado ya se migró (…). Géneros puestos ahora: 0.». Una base
     que ya tenía libros no recibe ninguno; solo se completan los géneros que falten.
   - **El scraper** trae del IIEP los informes que falten (del 17 en adelante).

   El sitio los muestra enseguida: la caché nota el cambio de la base.

   **Vuelta atrás de la migración** (si dijo otra cosa o el sitio quedó mal), con el respaldo anotado:
   ```
   sudo systemctl stop hermesfar
   sudo mv /var/lib/hermesfar/hermesfar.db /var/lib/hermesfar/hermesfar.db.migrada
   sudo rm -f /var/lib/hermesfar/hermesfar.db-wal /var/lib/hermesfar/hermesfar.db-shm
   sudo cp /var/backups/hermesfar/hermesfar-AAAAMMDDTHHMMSSZ/hermesfar.db /var/lib/hermesfar/
   sudo chown hermesfar:hermesfar /var/lib/hermesfar/hermesfar.db
   sudo systemctl start hermesfar
   ```
   La base vuelve a como estaba antes de migrar. Los archivos que la migración guardó en `media/` quedan, pero sin obra
   no se sirven a nadie. La base migrada queda aparte, en `hermesfar.db.migrada`.
4. **La primera cuenta (Hermes):**
   ```
   sudo -u hermesfar bash -c 'set -a; . /etc/hermesfar/env; HERMESFAR_DATOS=/var/lib/hermesfar node scripts/invitar-admin.ts'
   ```
   Imprime un link de `https://hermesf.ar/invitacion/…` que vence en 30 minutos. Hermes lo abre en el teléfono y crea
   su llave. Después, desde **Seguridad**: una segunda llave (la compu), el respaldo con contraseña y código, y los
   códigos de recuperación impresos.
5. **Las alertas:** `sudo -u hermesfar bash -c 'set -a; . /etc/hermesfar/env; HERMESFAR_DATOS=/var/lib/hermesfar node scripts/alertar.ts --probar'`.
   Tiene que llegar «Prueba de alertas» por cada canal configurado (§3, `docs/alertas.md`).
6. **Verificación en vivo** (§7).
7. **Después de migrar y verificar, se saca el legado del repo** (en la PC, por PR contra `v2`; no se toca el VPS):
   `legado/`, `scripts/migrar-legado.ts`, `tests/migrar-legado.test.ts`, el script `migrar:legado` de `package.json`
   las líneas de Quarto y de `legado/` del `.gitignore`, y las menciones en `README.md` y `AGENTS.md`. Antes, `git grep legado` para ver qué más lo nombra. Queda en el
   historial de git. Es la directriz de limpieza de `docs/directrices-hermes.md` («El repo»).

## 6. Publicar una versión nueva

Desde la PC, en la carpeta del repo, con la rama ya subida a GitHub:

```
deploy/publicar.sh v2         # o un tag, o un commit
```

Antes de tocar nada, `publicar.sh` muestra **qué se va a publicar**:
- el commit, quién lo hizo y cuándo;
- los commits nuevos respecto de lo que está andando;
- si cambia algo de `deploy/` (lo que corre como root), el detalle entero.

Pide escribir `s` para seguir, e instala **ese commit exacto**, aunque la rama se mueva mientras tanto.

La instalación respalda la base y arma la versión aparte, mientras el sitio sigue andando con la anterior. El armado no
corre como root ni ejecuta scripts de instalación de las dependencias: lo hace el usuario `hermesfar-build`, que la
instalación crea la primera vez. Después cambia la versión de forma atómica, pone sus unidades de systemd (solo las que
corren el código del sitio) y la prueba. Si la prueba falla, vuelve sola a la anterior (con sus unidades) y lo dice.

**Conviene proteger la rama `v2` en GitHub** (Settings → Branches): sin force-push, y con los cambios por PR revisado.

`publicar.sh` corre siempre el instalador de la versión que se instala, no el de la que está andando: un cambio en la
instalación o en un timer rige desde esa misma publicación. **Publicar es siempre a mano**, con este script y la
contraseña de sudo de Hermes: nada se publica solo cuando se pushea.

## 7. Verificación en vivo

- **Humo:** lo corre `instalar-version.sh` solo: `/salud` tiene que mostrar el commit nuevo, y además responden el
  inicio, el CV, los escritos, la vBiblioteca y el ingreso. A mano, desde la PC:
  ```
  curl -s https://hermesf.ar/salud                    # {"ok":true,"commit":"…"}
  curl -sI https://hermesf.ar/ | grep -iE 'strict-transport|content-security|x-frame'
  curl -sI https://hermesf.ar/pages/cv.html           # 301 a /cv
  curl -sI http://hermesf.ar/                         # 308 a https (Caddy)
  ```
- **Con el navegador:**
  - entrar con la llave;
  - abrir Biblioteca, Préstamos y Contenido;
  - guardar un cambio chico y ver que aparece en el sitio;
  - generar una invitación y anularla.
- **Los timers:** `systemctl list-timers 'hermesfar*'` muestra el respaldo, la nube, los informes y la vigilancia.
- **Logs:** `journalctl -u hermesfar -n 100` (sin errores nuevos) y `/var/log/caddy/hermesfar.log`.
- **Memoria:** `systemctl status hermesfar` (el tope es 600 MB, con margen para una subida de 45 MB; lo normal, menos de 150).
- **Período de observación:** 30 minutos después de la primera instalación; 5 minutos después de una actualización.

## 8. Reversión

Se decide antes de empezar: **si la verificación de §7 falla y no se arregla en 15 minutos, se vuelve atrás.** Decide
Hermes.

1. **Una versión nueva que no pasa la prueba de humo:** `instalar-version.sh` vuelve sola a la anterior. Para saber por
   qué: `ssh h-vps journalctl -u hermesfar -n 100`.
2. **Una versión que pasó la prueba pero anda mal**, desde la PC:
   ```
   deploy/volver.sh
   ```
   Vuelve a la versión previa en segundos, con sus unidades de systemd (las últimas 5 versiones quedan en
   `/opt/hermesfar/versiones/`).
3. **Si además hay que volver la base** (una migración que rompió algo): elegir el
   respaldo (`ssh h-vps sudo ls /var/backups/hermesfar`; `instalar-version.sh` hace uno justo antes de cada instalación)
   y:
   ```
   deploy/volver.sh h-vps --con-base hermesfar-AAAAMMDDTHHMMSSZ
   ```
   La base de ese momento queda aparte (`/var/lib/hermesfar/antes-de-volver-…`), por si hay que recuperar algo. Lo
   cargado después del respaldo se pierde: anotarlo en el registro.
4. **No hay reversión por DNS:** hermesf.ar no tenía un sitio antes. Si la v2 no se puede arreglar, el sitio viejo
   sigue en `https://hermesbv.github.io/hermesf.ar/`, y Caddy puede redirigir ahí mientras tanto (un bloque
   `hermesf.ar { redir https://hermesbv.github.io/hermesf.ar{uri} }` en lugar del de siempre).
5. **Si ERP-H ya andaba con su propio Caddy**, antes de §4.2:
   ```
   cd /opt/erp-h
   sudo docker compose stop caddy && sudo docker compose rm -f caddy
   sudo sed -i '/^COMPOSE_PROFILES=web/d' .env
   sudo docker compose up -d
   ```
   Reversión: volver a poner `COMPOSE_PROFILES=web` en `.env`, `sudo systemctl stop caddy` y `sudo docker compose up -d`.

## 9. Respaldos

- **Diario**, a las 4:30 (`hermesfar-respaldo.timer`), en `/var/backups/hermesfar/hermesfar-<fecha>/`:
  - la base copiada en caliente y verificada (`integrity_check`);
  - `media/`, con enlaces a lo que no cambió (cada respaldo nuevo ocupa poco).

  Se conservan los últimos 14 y el último de cada semana anterior, hasta 8 semanas: unos dos meses. Si falla, llega una
  alerta.
- **Antes de cada instalación**, uno más (lo hace `instalar-version.sh`).
- **La vigilancia avisa** si el último respaldo tiene más de 36 horas.
- **Fuera del VPS:** el VPS puede romperse entero. Una vez por semana, desde la PC de Hermes:
  ```
  deploy/bajar-respaldos.sh ~/Respaldos/hermesfar
  ```
  Usa la única regla de sudo sin contraseña (§4.7), que permite exactamente ese `tar` de solo lectura. Además, activar
  los respaldos automáticos de Vultr (Backups, en el panel del VPS).
- **En la nube**, todos los días a las 5:30 (`hermesfar-nube.timer`): los respaldos de `/var/backups/hermesfar`,
  cifrados en el VPS, a una carpeta del Google Drive de Hermes, con restic. Se conservan 14 días, 8 semanas y 12 meses.
  Configurarlo y restaurar: `docs/respaldo-nube.md`. La contraseña del repositorio va en Bitwarden.
- **Restaurar en un VPS nuevo:**
  1. preparar el VPS (§4) y publicar (§5.2);
  2. `sudo systemctl stop hermesfar`;
  3. copiar `hermesfar.db` y `media/` del respaldo a `/var/lib/hermesfar/`;
  4. `sudo chown -R hermesfar:hermesfar /var/lib/hermesfar`;
  5. `sudo systemctl start hermesfar`.

  Hace falta la misma `HERMESFAR_CLAVE`.
- **Ensayar una restauración** cada tres meses en una carpeta aparte: que la base abra y tenga los libros.

## 10. Lo que corre solo

| Timer | Cuándo | Qué hace | Si falla |
| --- | --- | --- | --- |
| `hermesfar-respaldo` | todos los días a las 4:30 | Respalda la base y `media/` | Alerta «El respaldo diario falló» |
| `hermesfar-nube` | todos los días a las 5:30 | Sube los respaldos a Drive, cifrados, y aplica la retención (los domingos, además, verifica) | Alerta «Falló hermesfar-nube.service»; sin configurar, no hace nada |
| `hermesfar-informes` | el 8 de cada mes a las 10 | Busca informes nuevos del IIEP; si hay, los baja, los verifica y los publica (y avisa) | Alerta; no publica nada a medias |
| `hermesfar-vigilar` | cada 5 minutos | Manda los avisos que dejó el sitio (el sitio no sale a internet). Revisa: el sitio responde, el respaldo es reciente, queda disco, no hay una ráfaga de ingresos fallidos, el scraper corrió, la base está sana, la nube subió en los últimos 3 días (o, si no está configurada, lo recuerda una vez por semana) | Avisa lo que encuentre |

Cualquiera de estas unidades que termine con error dispara `hermesfar-alerta@`, que avisa por los canales configurados.
El scraper también se puede correr a mano (§5.3), y con `--ver` muestra lo que publicaría sin tocar nada.

## 11. Lo que se ensayó y lo que no

Ensayado en local, con los mismos scripts y en carpetas temporales:

- **La instalación (22/12/2026):** la instalación completa; una versión rota a propósito, que vuelve sola; la reversión
  a mano con la base; el respaldo y su rotación; `systemd-analyze verify`.
- **El scraper y las alertas (28/12/2026):**
  - el scraper contra la página real del IIEP: trajo los informes 17 a 20, verificados por el número en el PDF y por
    Hermes como colaborador;
  - las alertas con canales falsos (archivo, un Telegram, un Signal y un SMTP locales);
  - `systemd-analyze verify` de las unidades nuevas.
- **Las correcciones de la instalación en h-vps (28/12/2026):**
  - la instalación completa sobre las unidades copiadas a mano en §4.4, con el instalador tomado de la versión nueva
    (como `publicar.sh`): puso las unidades de la nube, cambió el timer de los informes y lo reinició;
  - una versión rota que además cambiaba un timer: volvió sola, con el timer como estaba;
  - una versión que cambiaba un timer y andaba, y después `volver-atras.sh`: el timer volvió a como estaba;
  - la vBiblioteca en su subdominio: la prueba de humo la pidió con ese nombre y comprobó el 301 de `/vbiblioteca`;
  - el clon por ssh, como con el repo privado (`docs/despliegue/repo-privado.md`), con un ssh falso;
  - `deploy/unidades.sh` (`tests/unidades.test.ts`), el respaldo en la nube contra un remoto falso
    (`tests/nube.test.ts`) y el subdominio (`tests/vbiblio.test.ts`);
  - `systemd-analyze verify` de las unidades de la nube y de los informes.

Sin ensayar, porque hace falta el VPS:

- **El Caddyfile:** no se pudo validar acá, porque se negó la descarga del binario de Caddy. El paso 4.5 lo valida antes
  de cargarlo.
- **El arranque real bajo systemd**, con su endurecimiento.
- **Los certificados.**
- **El DNS de Vultr.**
- **La regla de sudo de §4.7.**
- **Los canales reales de las alertas.**
- **Drive de verdad** (el flujo de `rclone authorize`) y la unidad de la nube con su endurecimiento.
- **El subdominio de la vBiblioteca** con su certificado.

La primera vez en el VPS, anotar en el registro todo lo que difiera de esta receta.

**Más adelante, el repo privado:** cuando Hermes apague GitHub Pages, los pasos (y el orden) para pasar el repo a
privado con una deploy key de solo lectura en el VPS están en `docs/despliegue/repo-privado.md`.

## 12. Errores conocidos

| Síntoma | Causa | Solución |
| --- | --- | --- |
| El servicio no arranca y el log dice «Falta HERMESFAR_ORIGEN» o «Falta HERMESFAR_CLAVE» | `/etc/hermesfar/env` incompleto o sin permiso de lectura para `hermesfar` | Completarlo; `sudo chown root:hermesfar` y `sudo chmod 640` |
| `deploy/publicar.sh` dice «Permission denied (publickey)» | La llave ssh de la PC no está en el usuario `fisterra` del VPS | `ssh-copy-id h-vps` (con la contraseña, si el VPS la acepta todavía) o cargarla desde la consola de Vultr |
| El teléfono no ofrece la llave en `hermesf.ar` | La llave se creó con otro `HERMESFAR_RP_ID` | Tiene que ser `hermesf.ar` desde el primer día; si no, crear una llave nueva |
| No llegan las alertas | Un canal mal configurado | `node scripts/alertar.ts --probar` (§5.5) dice qué canal falló; `docs/alertas.md` |
| El scraper avisa «no entiende la página del IIEP» | El IIEP cambió su página | Cargar el informe a mano desde Escritos y avisar para adaptar `src/lib/informes.ts` (con una página guardada nueva en `tests/fixtures/iiep/`) |
| `npm ci` se queja de scripts de instalación no aprobados | Un npm nuevo que pide aprobar `better-sqlite3` y `sharp` | En la carpeta de la versión, `sudo npm install-scripts approve better-sqlite3 sharp`, o usar el npm que trae Node 24 |
| Subir un PDF da «El pedido es demasiado grande» o «pasa de 45 MB» | El archivo pasa de 45 MB | Achicarlo (o subir el tope en `src/lib/media.ts`, el middleware, `astro.config.mjs` y el Caddyfile, todos juntos) |
| Un escrito nuevo no muestra los minutos de lectura, o el scraper dice «¿falta pdftotext?» | Falta `pdftotext` | `sudo apt install poppler-utils` |
| `ssh h-vps` (o `deploy/publicar.sh`) se queda colgado sin pedir nada | El agente de llaves de GNOME espera una ventana que no aparece | `IdentityAgent none` en el bloque `Host h-vps` de `~/.ssh/config` (§2): la frase se pide en la terminal |
| `fallocate` dice «Text file busy», o `/etc/fstab` tiene dos líneas de `/swapfile` | Se corrió §4.0 con el swap de Vultr ya activo | No hace falta crear nada (`swapon --show`); borrar la línea repetida de `/etc/fstab` con `sudo nano /etc/fstab` |
| Caddy no arranca, o el log dice «permission denied» en `/var/log/caddy/hermesfar.log` | El Caddyfile se validó como root y los logs quedaron de root | `sudo chown -R caddy:caddy /var/log/caddy` y `sudo systemctl restart caddy`; validar siempre con `sudo -u caddy caddy validate …` (§4.5) |
| `alertar.ts --probar` dice «No hay ningún canal elegido» | `HERMESFAR_ALERTAS` vacío: lo de fábrica hasta que Hermes elija | No es un error. Para elegir uno: `docs/alertas.md` |
| Llega «Falló hermesfar-nube.service» | El token de Drive, la contraseña del repositorio o Drive lleno | `journalctl -u hermesfar-nube -n 30`; la tabla de `docs/respaldo-nube.md` |
| erp.hermesf.ar da 404, o te devuelve a la llave en bucle | Falta `HERMESFAR_ERP_HOST`, o el usuario o el secreto no coinciden con los de ERP-H | La receta de ERP-H (`DESPLIEGUE.md`), §8 y §15 |
| `viblio.hermesf.ar` no abre, o `hermesf.ar/vbiblioteca` redirige a un sitio que no carga | Falta el registro `A` de `viblio`, o el bloque de Caddy, o se puso la variable antes | §4.8, en orden; mientras tanto, un `#` delante de `HERMESFAR_VBIBLIO_HOST` y reiniciar |
| `sudo systemctl reload caddy` falla | La API de administración de Caddy está cerrada (`admin off`) | `sudo systemctl restart caddy` |
| Caddy no saca el certificado | El dominio no está delegado en Vultr todavía, o los puertos 80 y 443 están cerrados (en `ufw` o en el firewall de Vultr) | `dig +short hermesf.ar`, el panel de Vultr y `journalctl -u caddy -n 50` |
| ERP-H no abre después de instalar este Caddy | Su contenedor no está corriendo o sigue con su Caddy propio | `sudo docker compose ps` en `/opt/erp-h`; §8.5 |
