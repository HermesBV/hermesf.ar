# Las directrices de Hermes

Lo que Hermes pidió para su sitio, escrito para que cualquier persona o agente que lo toque lo respete. Cada una con la
fecha y dónde vive en el código. Si algo de acá choca con otro documento, manda esto; si Hermes pide otra cosa, se
actualiza acá primero.

## Textos

- **La descripción del inicio**, textual (28/12/2026): «Consultoría de Ciberseguridad en Ch'aska y Coordinador de
  Datos del área Macro del IIEP (FCE-UBA)». → `src/lib/textos-hermes.ts` (`DESCRIPCION`); Hermes la edita desde el
  panel.
- **Las palabras clave** arriba del nombre: «Sociología · Economía · Datos · Ciberseguridad», con «Ciberseguridad»
  después de «Datos» (28/12/2026). → `VOLANTA`.
- **«Email», nunca «Correo»**, en todo el sitio, público y panel (28/12/2026).
- **El botón del CV dice «CV»**, no «Ver el CV» (28/12/2026).
- **Menos texto aclaratorio** (28/12/2026). Lo justo: un título, un dato, un botón. Antes de sumar una explicación,
  preguntarse si hace falta. Vale también para las pantallas de acceso desde su revisión del 29/12/2026.
- **El teléfono no se publica** (22/12/2026).

## Escritos

- **El «Último escrito» del inicio es siempre un escrito propio de Hermes, nunca una colaboración** (28/12/2026). →
  `src/pages/index.astro`.
- **Las colaboraciones** (los informes del IIEP, y cualquier obra marcada «Participé como colaborador» en el panel)
  pueden aparecer en «Escritos recientes», con una aclaración sutil en el subtítulo: «Colaboración · …» (28/12/2026). En
  la página Escritos, los informes van en su propia sección, que ya dice «Colaboración». → `obras.rol`,
  `src/components/ListaObras.astro`.

## Informes de coyuntura del IIEP

- **Se cargan como los anteriores** (28/12/2026):
  - tipo «informe», serie «Informe de coyuntura macroeconómica», el número;
  - el mes, que sale del número (el N° 1 es mayo de 2025);
  - lugar «IIEP-Macro · FCE-UBA», colaboración;
  - el PDF con el nombre «Informe macroeconómico N <número>.pdf» y la dirección `/escritos/informe-coyuntura-<número>.pdf`.
- **No se pide más a mano: un scraper mensual dentro de la web** (28/12/2026). → `src/lib/informes.ts`,
  `scripts/informes.ts`, `hermesfar-informes.timer`.
  - **Corre el 8 de cada mes**, a las 10 (28/12/2026; Hermes: «los informes del iiep los puede descargar el 8 de cada
    mes»).
  - Si un mes no hay nada nuevo, no hace nada.
  - Si la página cambia y no la entiende, falla avisando. **Nunca publica algo a medias.**
  - Un informe se publica solo si su PDF dice su número y nombra a Hermes entre los colaboradores. Si no lo nombra, no
    se publica, y se avisa.

## Alertas

- **Hermes recibe un aviso por email, Telegram o Signal cuando algo falla** (28/12/2026):
  - el scraper, el respaldo diario o el servicio caído;
  - además, el disco, las ráfagas de ingresos fallidos y los cambios de acceso.
- **Se configura por variables de entorno, con un canal o varios.** Las claves (SMTP, el token del bot) nunca van al
  repo. → `src/lib/alertas.ts`, `docs/alertas.md`.
- **El canal es Telegram** (29/12/2026, lo eligió Hermes). El paso a paso para cargarlo: `docs/alertas.md`.
- **Sin canal no hay error** (28/12/2026): `HERMESFAR_ALERTAS` queda vacía hasta que Hermes elija uno, y mientras
  tanto las alertas quedan en el registro. Ni el sitio, ni los timers, ni `alertar.ts --probar` fallan por eso.

## vBiblioteca

- **Vive en su subdominio, `viblio.hermesf.ar`** (28/12/2026; el nombre lo confirmó Hermes, «viblio», sin la b). Ahí
  se ve en la raíz; `hermesf.ar/vbiblioteca` redirige con un 301 y los links del sitio apuntan al subdominio. Es
  configurable (`HERMESFAR_VBIBLIO_HOST`): mientras no esté puesta, vive en `/vbiblioteca`. → `src/middleware.ts`,
  `src/lib/enlaces.ts`, receta §4.8.
- **Los lomos se colorean por década** (lo recomendado de la maqueta, 28/12/2026).
- **El gráfico sigue al color elegido** (por década o por país) y a los filtros (28/12/2026).
- **Un clic en el título de una columna ordena la tabla; otro clic invierte el orden** (28/12/2026).
- **Pedir un libro** (28/12/2026): un link `mailto:` a Hermes con el asunto y el cuerpo listos, y un hueco para que la
  persona diga quién es. El cuerpo: «Hola Hermes, quiero pedirte prestado el libro "<título>" de <autor>. Soy ____.»
  → `src/pages/vbiblioteca/[id].astro`.
- **En el sitio público dice «Prestado», nunca a quién** (22/12/2026).

## Diseño

- **La dirección visual es la recomendada de la maqueta**: A, editorial, con el inicio en bento (28/12/2026). → los
  tokens en `src/styles/identidad.css`.
- **Series Macro** (https://series.economicas.uba.ar) tiene una tarjeta en el inicio y un botón en la barra
  (28/12/2026). → `src/lib/enlaces.ts`.

## CV

- **La experiencia empieza por «Consultoría en Ciberseguridad — Ch'aska, desde octubre de 2026»** (28/12/2026; Hermes
  la confirmó así). → `CV_CHASKA`.
- **Pendiente:** los eventos académicos que faltan (el «No almuerzo» de coyuntura del área Macro del IIEP, el workshop
  de fin de año de 2026 y el seminario de la UNAM). Se cargan cuando Hermes pase las fechas, los títulos y los
  archivos; no se inventan datos.

## Acceso y despliegue

- **El ingreso es primero con contraseña y código de 6 números** (29/12/2026, la revisión de los accesos que había quedado
  pendiente; Hermes: «no es más fácil un codigo 6 dígitos en mi app de auth? q es lo q ya uso y solo se ingresa con mi
  huella? hagamos eso de primera opción, no con bluetooth no me gusta»).
  - **El ingreso:** usuario, contraseña y código, en un solo formulario. La llave de acceso queda abajo, como segunda
    opción, y ya no aparece sola en el autocompletado del usuario.
  - **La invitación:** primero la contraseña y el código; la llave, como segunda opción. La cuenta de Hermes se puede
    armar sin llave.
  - **El código solo, no:** sería un solo factor. → `src/pages/ingresar.astro`, `src/pages/invitacion/[token].astro`.
- **El servidor se llama `h-vps`**, que es su nombre en Vultr, y ese es su único atajo de ssh. Nunca «vps» (28/12/2026;
  Hermes: «vps no debiera ser el atajo, tendría q ser solo h-vps q es su nombre»). Los scripts de `deploy/` lo usan por
  omisión. Su IP no va en el repo.
- **El usuario de administración en `h-vps` es `fisterra`**, con `sudo` y contraseña; lo eligió Hermes al crearlo
  (28/12/2026). El usuario del servicio sigue siendo `hermesfar`.
- **Nadie publica sin Hermes:** el despliegue corre con `sudo` en el VPS, y sudo le pide su contraseña
  (`deploy/publicar.sh`, 28/12/2026). → `docs/despliegue/receta.md`.
- **Publicar es siempre a mano** (28/12/2026), con `deploy/publicar.sh` y la contraseña de sudo de Hermes: nada se
  publica solo cuando se pushea. Ni un webhook, ni una acción de GitHub, ni un timer que baje versiones.
  - **Antes de publicar, se ve qué y se confirma** (29/12/2026): el commit, lo que cambia y, si cambia la instalación, el
    detalle. Se instala ese commit exacto, armado sin root.
- **Publicar también pone los servicios** (28/12/2026): la instalación deja las unidades de systemd iguales a las de la
  versión (un timer que cambió se reinicia), y volver atrás las deja como estaban. → `deploy/unidades.sh`.
- **El respaldo también va a la nube, cifrado** (28/12/2026; Hermes: «conviene q agreguemos respaldo en la nube en otro
  lado? tipo drive? tendrían q ser cifrados idealmente»): todos los días, a su Google Drive, con restic (cifrado en el
  VPS) y rclone. La contraseña del repositorio la guarda Hermes en Bitwarden: sin ella no se restaura. Tiene que servir
  después para ERP-H. → `deploy/nube.sh`, `docs/respaldo-nube.md`.
  - **La vigilancia lo mira** (28/12/2026): configurado y sin subir hace más de 3 días, un error (uno por día mientras
    siga); sin configurar, un aviso por semana. → `scripts/vigilar.ts`.
- **El repo pasa a privado más adelante**, cuando Hermes lo diga y después de apagar GitHub Pages (28/12/2026). El VPS
  baja el código con una deploy key de solo lectura, en root. → `docs/despliegue/repo-privado.md`.
- **ERP-H va en `erp.hermesf.ar`, solo para Hermes con su sesión de la web** (29/12/2026; Hermes: «tendría q ser
  en erp.hermesf.ar, pero no aparecer en la web principal, solo para mí si inicié sesión en la web»).
  - **La puerta:** un pase de un solo uso, la cookie propia `__Host-hf_erp` y `forward_auth` en Caddy, con la
    identidad y un secreto compartido. Entra solo el rol admin.
  - **Visibilidad:** ningún link público; el botón está en el panel.
  - **Acceso de emergencia:** por túnel ssh, con la clave y el TOTP de ERP-H.
  - **Apagada** mientras no esté `HERMESFAR_ERP_HOST`. → `src/lib/acceso/erp.ts`, receta §4.10.
  - **ERP-H, sin Docker ni Tailscale** (Hermes: «hay q sacarle lo de tailscale q integrarlo como está y ya»): systemd
    con su usuario `erph`. La receta está en el repo de ERP-H.
  - **Su bot de Telegram** es otro, aparte del de las alertas. Carga tareas, compras y contactos con un valor por
    renglón y confirmación.
- **Los permisos de cada persona son casillas, en un solo lugar: Personas, en el panel de Hermes** (29/12/2026; Hermes:
  «con ckeckbox darles permisos o no a distintas áreas o comandos de telegram. por ejemplo, le voy a armar un usuario a
  mi novia para q pueda cargar listas de compras o pendientes de la casa, pero no otro tipo de tarjetas»).
  - **Las casillas:**
    - en la web: Biblioteca, Préstamos, Importar Excel, Contenido y escritos;
    - en ERP-H: Entrar, Tareas, Compras, Contactos, Calendario y Mapa, más sus grupos (todos o una lista);
    - «Sus tarjetas con fecha van a tu Google Calendar», apagada por omisión;
    - «Usar el bot».
  - **Los comandos del bot salen de las áreas:** Tareas es /tarea, Compras /compra, Contactos /contacto.
  - **Personas y el registro son solo del admin,** para que nadie se dé permisos a sí mismo.
  - **ERP-H los hace cumplir en su servidor,** no solo escondiendo botones.
  - **Cada persona vincula su chat de Telegram** desde Seguridad, con un código de un solo uso.
  - → `src/lib/acceso/permisos.ts`, `src/pages/panel/personas/[id].astro`.
- **Dos bots de Telegram:** el de los avisos (solo Hermes) y el de ERP-H (Hermes y su novia) (29/12/2026).
- **El README de hermesf.ar va a nombrar las apps que integra (ERP-H, con el link a su repo) recién cuando el repo sea
  privado** (29/12/2026). Mientras sea público, no.
- **Lo aprendido al preparar h-vps** (28/12/2026), para que no haya que corregir a mano:
  - el Caddyfile del repo viene listo para copiar (sin bloques de prueba; ERP-H, comentado);
  - los logs de Caddy son del usuario `caddy`, y el Caddyfile se valida como `caddy`, nunca como root;
  - la clave se genera con `openssl` y se carga con `sed`, sin abrir el archivo;
  - `env.ejemplo` trae solo `https://hermesf.ar` como origen y las alertas vacías.
