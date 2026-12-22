# hermesf.ar v2: el plan

**Estado:** propuesta para validar con Hermes · 22/12/2026 · rama `v2`.

**El pedido, en una línea.** La web personal de Hermes, rápida y vistosa, en un VPS. Lleva la vBiblioteca, un acceso
privado muy seguro y simple para Hermes, y cuentas para otras personas que entran solo con un link de invitación.
Desde su panel, Hermes carga libros y edita todo el contenido del sitio.

**Lo que hay que decidir ahora** (§9): la dirección visual, sobre la maqueta. Hasta esa decisión no se programan las
pantallas.

## 1. La maqueta

Está en `docs/diseno/maqueta/` y se abre en el navegador:

```
cd docs/diseno/maqueta && python3 -m http.server 8737
# y abrir http://127.0.0.1:8737/
```

El control de abajo a la derecha recorre las pantallas. Cada pantalla tiene su dirección en la URL (por ejemplo
`#dir=b`, `#vista=biblioteca&color=pais`), así que cualquiera vuelve a pedir la misma. Las capturas, a 1280 y 390 de
ancho, están en `docs/diseno/capturas/`, y `contactos.html` las muestra todas juntas.

Los libros de la maqueta son los reales (la lista ya es pública). Es inventado todo lo privado: a quién se prestó cada
libro, las personas, las invitaciones y el registro de accesos. El dato de Series Macro también es inventado, y la
maqueta lo marca como «dato de ejemplo».

### Las tres direcciones

| | Cómo se ve | Capturas | Lo que cuesta |
| --- | --- | --- | --- |
| **A. Editorial académica** | Papel y tinta, Fraunces para los títulos y Source Sans para el texto, filetes finos, un solo acento (el verde de hoy). Parece un journal. Tiene tema claro y oscuro | 01, 02 | Bajo. Es CSS y dos fuentes |
| **B. Grilla bento** | Gris neutro, tarjetas blancas con sombra suave que se levantan al pasar el mouse, títulos en sans | 03, 04 | Bajo a medio. La grilla es CSS; lo que cuesta es tener contenido para cada tarjeta (por eso «leyendo ahora» y el dato de Series Macro) |
| **C. Oscuro con acento** | Casi negro, verde vivo, detalles en monoespaciada y un brillo sutil | 05, 06 | Bajo. Solo tiene tema oscuro: un tema claro sería una segunda paleta. Los textos largos cansan más en oscuro |
| **Recomendada: A con el inicio en bento** | La tipografía y el aire de A; el inicio como grilla de tarjetas | 07, 08 | Bajo a medio. Suma lo de A y lo de B |

Recomiendo la combinación porque el inicio en bento muestra mucho en una pantalla (quién es, lo último que escribió,
qué lee, un dato vivo y la biblioteca), y el resto del sitio, que es de lectura, gana con el aire editorial.

### Los agregados

| Agregado | Dónde se ve | Lo que cuesta |
| --- | --- | --- |
| **Búsqueda con Ctrl+K** sobre escritos, presentaciones y libros | 09 | Bajo a medio (un día). Pagefind no sirve acá: arma el índice al compilar el sitio, y el contenido de v2 cambia al guardar. En su lugar, el servidor regenera un índice JSON chico en cada cambio (unos 20 KB comprimido), y la paleta (unos 5 KB) lo baja recién la primera vez que se abre |
| **La estantería**: lomos coloreados por década (o por país), con un histograma por década que filtra al tocarlo | 02, 10, 23 | Medio a bajo. Ya está resuelta en la maqueta. Los 553 lomos salen del servidor como HTML (unos 60 KB comprimido) y el navegador no dibuja los que están fuera de pantalla |
| **Leyendo ahora**: un libro marcado desde el panel | 07 | Bajo. Es un ajuste en el panel |
| **Un dato vivo de Series Macro** (la inflación mensual con su línea de 12 meses) | 07 | Bajo si Series Macro publica un JSON o CSV estable; medio si hay que armarlo. El servidor lo trae cada 6 horas y lo guarda. Si falla, muestra el último dato con su fecha y nunca demora la página |
| **Tiempo de lectura** en los escritos | 01, 07 | Bajo. Se calcula al subir el PDF, a partir de su texto |
| **Barra de progreso de lectura** | no está en la maqueta | Bajo, pero sirve solo para textos publicados como página. Hoy los escritos son PDF y se abren en el visor del navegador, donde no aplica |
| **Imagen para compartir** (la tarjeta que aparece al pegar un link en WhatsApp o LinkedIn) | 24 | Medio a bajo. Se genera al guardar cada escrito o página, con una plantilla (satori y resvg) |

### Las otras pantallas (en la dirección A)

- **vBiblioteca:** estante, lista con búsqueda, ficha del libro (se abre con una transición desde el lomo) y tema
  oscuro (02, 10 a 13). Un libro prestado se distingue por una cinta que asoma arriba del lomo, no solo por el color
  (prueba en gris, 23). La página pública dice «prestado», nunca a quién.
- **Acceso** (14, 15): un botón grande, «Entrar con llave de acceso», y abajo la contraseña con código como respaldo.
  No hay registro abierto.
- **Invitación** (16, 17): quien abre el link ve qué va a poder hacer, pone su nombre y crea su llave. Un link vencido o
  usado dice que ya no sirve, sin más detalle.
- **Panel** (18 a 22): resumen con la carga rápida de libros y los préstamos; textos del sitio en Markdown con vista
  previa; subida de PDF y presentaciones; personas e invitaciones; llaves, respaldo y registro de accesos. En el
  teléfono, el panel usa pestañas abajo.

## 2. La pila

**Astro en modo servidor, con el adaptador de Node, SQLite y Caddy delante.** Es la propuesta del capitán, y la
mantengo: una sola pila en TypeScript (como SeriesM v2), cero JavaScript por defecto en las páginas públicas y
componentes que se leen como HTML.

Un ajuste: **nada se prerenderiza al compilar.** El contenido vive en la base y cambia cuando Hermes guarda, así que
un sitio compilado quedaría viejo hasta la próxima compilación. Cada página se arma en el servidor desde SQLite (menos
de 2 ms) y se guarda en una caché en memoria hasta el próximo cambio (§5).

| Pieza | Qué se usa | Por qué |
| --- | --- | --- |
| Servidor | Astro, `output: 'server'`, `@astrojs/node` en modo `standalone` | Un solo proceso Node de unos 100 MB; HTML del servidor, sin hidratar nada en lo público |
| Base | SQLite con `better-sqlite3`, modo WAL | Lectura síncrona y rápida; un archivo, fácil de respaldar. ERP-H usa lo mismo |
| Llaves de acceso | `@simplewebauthn/server` y `@simplewebauthn/browser` | La biblioteca de referencia para WebAuthn en Node |
| Contraseñas y códigos | `@node-rs/argon2` (argon2id) y `otpauth` (TOTP) | Sin compilación nativa en el VPS |
| Markdown | `marked` y `sanitize-html` con lista blanca | El mismo renderizador para la vista previa y para el sitio: lo que se ve es lo que se publica |
| Imágenes | `sharp`: AVIF y WebP en tres anchos al subir | El retrato y las imágenes de los textos pesan poco en el teléfono |
| Imagen para compartir | `satori` y `@resvg/resvg-js` | Se genera una vez, al guardar |
| Transiciones | `@view-transition { navigation: auto }` en CSS | Transiciones entre páginas sin JavaScript (Chrome, Edge y Safari; Firefox navega igual, sin la animación) |
| Pruebas | Vitest y Playwright, con el autenticador virtual de Chrome para probar las llaves sin un teléfono | §7 |

**SvelteKit**, la alternativa que nombró el capitán, no suma nada acá: lo interactivo es poco (la paleta de búsqueda,
el filtro de la biblioteca, el editor), y Astro manda menos JavaScript en lo público.

## 3. El modelo de datos

Una base SQLite (`/var/lib/hermesfar/hermesfar.db`) y una carpeta de archivos (`/var/lib/hermesfar/media/`), las dos
fuera del repo. Las tablas:

| Tabla | Qué guarda |
| --- | --- |
| `libros` | título, autor, editorial, año (vacío si no se sabe), país, notas, quién y cuándo lo cargó o lo cambió. Borrar es marcar `borrado_en`, para poder deshacer |
| `prestamos` | libro, a quién, desde, hasta (vacío mientras está prestado), nota. A lo sumo un préstamo abierto por libro |
| `libros_busqueda` | índice FTS5 sin tildes para buscar en el servidor (el panel y la página sin JavaScript) |
| `paginas` y `paginas_versiones` | el Markdown de cada texto del sitio (inicio, biblioteca, pie) y cada versión guardada, para volver atrás |
| `cv_secciones` y `cv_entradas` | el CV como datos: cada entrada con título, lugar, período y detalle, en orden |
| `obras` | escritos y presentaciones: tipo, título, serie y número, fecha, lugar, resumen, archivo, minutos de lectura, orden y si está publicada |
| `archivos` | cada archivo subido: nombre, tipo, tamaño, su sha256 (que es también su nombre en disco) y sus variantes |
| `ajustes` | lo suelto: el libro que está leyendo, el dato de Series Macro guardado |
| `usuarios` | nombre, nombre de usuario, rol (`admin` o `editor`), si está activo, quién lo invitó; y, si eligió el respaldo, el hash de la contraseña y el secreto TOTP cifrado |
| `llaves` | cada llave de acceso: id de la credencial, clave pública, contador, nombre («iPhone de Hermes»), creada y usada |
| `codigos_recuperacion` | diez códigos por persona, guardados como hash, de un solo uso |
| `invitaciones` | el hash del token, el rol, la nota, quién la creó, cuándo vence, y si se usó o se anuló |
| `sesiones` | el hash del id de sesión, la persona, cuándo se creó, se usó y vence, y cuándo se reautenticó |
| `accesos` | el registro: cuándo, quién (o el nombre que se intentó), qué pasó, desde qué IP y navegador |
| `meta` | la versión del esquema y la versión del contenido (§5) |

## 4. El acceso y las invitaciones

**Las llaves de acceso (passkeys) son la puerta principal.** Usan la huella, la cara o el PIN del teléfono o la compu.
No hay nada que adivinar ni que robar por phishing: la llave solo responde a `hermesf.ar`.

- **El primer ingreso.** No hay contraseña de fábrica. En el VPS, una orden (`npm run admin:invitar`) imprime un link de
  invitación de administrador que vence en 30 minutos. Hermes lo abre y crea su llave.
- **Entrar.** «Entrar con llave de acceso», sin escribir el usuario (credenciales descubribles), con verificación del
  usuario obligatoria. El campo de usuario también ofrece las llaves en el autocompletado.
- **El respaldo.** Contraseña de 12 caracteres o más (argon2id, contrastada con una lista de claves comunes) más un
  código de 6 números de una app (TOTP; un mismo código no sirve dos veces). Sin el celular, uno de los diez códigos de
  recuperación, que se imprimen. El panel le avisa a Hermes mientras tenga una sola llave y ningún respaldo.
- **El límite de intentos.** Cinco fallos por cuenta o por IP en 15 minutos frenan esa cuenta o IP 15 minutos, y el
  tiempo crece si siguen. Todo intento queda en el registro de accesos.
- **Las sesiones.** Una cookie `__Host-` con `HttpOnly`, `Secure` y `SameSite=Lax`; el id es aleatorio y la base guarda
  solo su hash. Vencen a los 14 días sin uso y a los 30 días en total. Se renuevan al entrar. Desde el panel se cierran
  las otras sesiones.
- **La reautenticación.** Lo delicado pide haber usado la llave en los últimos 10 minutos: invitar a un administrador,
  quitar a alguien, agregar o borrar una llave, cambiar el respaldo y generar códigos nuevos.
- **Las protecciones de siempre.** Comprobación de origen en todo lo que escribe (`security.checkOrigin` de Astro) más un
  token por formulario; CSP estricta sin scripts en línea; HSTS; `frame-ancestors 'none'`; archivos subidos revisados por
  su contenido (PDF, PPTX, PNG, JPG, WebP, AVIF; nunca SVG ni HTML).

**Las invitaciones.** Nadie pide acceso desde el sitio.

1. En el panel, Hermes elige qué puede hacer la persona (editar la biblioteca, o administrar todo), cuándo vence el
   link (24 horas, 7 o 30 días) y una nota para él.
2. El servidor crea un token de 32 bytes, guarda solo su hash y muestra el link una sola vez.
3. Quien lo abre ve qué va a poder hacer, pone su nombre y crea su llave (o, si su dispositivo no tiene llaves,
   contraseña y código).
4. El link se marca usado en la misma transacción que crea la cuenta: dos personas con el mismo link no pueden entrar
   las dos. Un link vencido, usado, anulado o inventado da el mismo mensaje.
5. Hermes anula un link sin usar o le quita el acceso a alguien cuando quiere. Quitar el acceso cierra sus sesiones en
   el acto.

**Los roles.**

| Puede | Visitante | Editor | Admin (Hermes) |
| --- | --- | --- | --- |
| Ver el sitio y buscar | sí | sí | sí |
| Ver a quién se prestó cada libro | no | sí | sí |
| Cargar, editar y borrar libros; anotar préstamos | no | sí | sí |
| Importar el Excel | no | no | sí |
| Editar textos, CV, escritos y archivos | no | no | sí |
| Invitar, quitar personas, ver el registro de accesos | no | no | sí |

## 5. Cómo vive el contenido y cómo se ve al guardar

**Todo el contenido vive en la base**: los textos en Markdown, el CV, los escritos y la biblioteca. Los archivos
(PDF, presentaciones, imágenes) van a la carpeta `media/`, con su sha256 como nombre. El repo queda con el código y
nada de datos.

**Al guardar:**

1. El cambio se escribe en una transacción que también suma uno a la versión del contenido (`meta.version`).
2. La caché en memoria de las páginas armadas se vacía (es un solo proceso, así que no hay nada que coordinar).
3. En la misma vuelta se regeneran el índice de búsqueda y, si cambió un escrito o una página, su imagen para
   compartir.
4. La próxima visita arma la página de nuevo (menos de 2 ms) y la vuelve a guardar en la caché.

**Hacia el navegador:** el HTML sale con `Cache-Control: no-cache` y un `ETag` con la versión del contenido. Mientras
nada cambie, el navegador recibe un 304 vacío. CSS, JS y fuentes llevan un hash en el nombre y se guardan un año.
Caddy sirve `media/` directo del disco, con caché larga, porque el nombre cambia si cambia el archivo.

**Las versiones:** cada guardado de un texto queda en `paginas_versiones`, y el panel deja ver y volver a cualquiera.

## 6. La migración del contenido

| Qué | De dónde | Cómo | A confirmar con Hermes |
| --- | --- | --- | --- |
| Biblioteca (553 libros) | `bds/Biblioteca.csv` | Un script de importación. El año `-` queda vacío; los 27 «prestado: Sí» pasan a préstamos abiertos con «a quién» sin anotar | Que anote a quién prestó cada uno (el panel los lista) |
| El Excel | la PC de Hermes (no está en el repo) | Una importación desde el panel: muestra qué libros son nuevos, cuáles cambiaron y cuáles faltan antes de confirmar | Hasta cuándo convive con el panel |
| CV | `pages/cv.qmd` | A `cv_secciones` y `cv_entradas`, entrada por entrada | — |
| Escritos propios (4) | `pages/publicaciones.qmd` y `pages/Escritos/` | A `obras`, con su PDF en `media/` | — |
| Informes de coyuntura (16) | ídem | Ídem. **El sitio de hoy lista del 1 al 12:** los PDF del 13 al 16 están en el repo y no figuran. Saqué los títulos de cada PDF; los meses (mayo a agosto de 2026) son deducidos | Los meses del 13 al 16 |
| Presentaciones (2) | `pages/presentaciones.qmd` y `pages/Presentaciones/` | A `obras`. **La del Seminario UCA está en el repo y no figura en la página**; la fecha (septiembre de 2026) sale del archivo | La fecha y el título de la UCA |
| Foto | `img/foto.jpg` | A `media/`, con sus variantes AVIF y WebP | — |
| Textos del inicio | `index.qmd` | A `paginas`. La bajada de la maqueta la escribí yo a partir del CV | El texto de la bajada |
| Las direcciones viejas | GitHub Pages | Redirecciones 301 (`/pages/cv.html`, `/pages/publicaciones.html`, `/pages/vbiblioteca.html` y los PDF de `/pages/Escritos/`) para que no se rompan los links que ya circulan | — |

Recomiendo **no publicar el teléfono** (el sitio de hoy lo muestra en el inicio y en el CV): atrae llamadas y mensajes
no deseados, y el correo alcanza. Lo decide Hermes.

## 7. Las pruebas y la revisión de seguridad

- **Acceso:** crear y usar una llave (con el autenticador virtual de Chrome), el respaldo con contraseña y código, un
  código de recuperación usado dos veces, el límite de intentos, el vencimiento y el cierre de sesiones.
- **Invitaciones:** un solo uso aun con dos pedidos a la vez, vencida, anulada, inventada, y que el mensaje sea el mismo
  en los cuatro casos.
- **Permisos:** un editor no puede editar textos, invitar ni ver el registro; un visitante no ve a quién se prestó un
  libro ni llega al panel. Se prueba contra el servidor, no contra los botones.
- **Biblioteca:** alta, edición, baja y deshacer; préstamo y devolución; la importación del Excel con un archivo de
  prueba.
- **Contenido:** que lo guardado se vea en la próxima visita (la caché se vacía) y que el Markdown no deje pasar
  scripts.
- **Revisión de seguridad** antes de dar el despliegue por listo, con la lista del §4 como guía.

## 8. El despliegue

**El VPS lo elige Hermes** (pendiente p-32); es el mismo que va a tener ERP-H. ERP-H ya corre en Docker con un Caddy en
su `compose`, así que propongo lo mismo para hermesf.ar, con un solo Caddy para los dos dominios:

- hermesf.ar en su propio contenedor (`node:22-bookworm-slim`), con la base y `media/` en un volumen
  (`/var/lib/hermesfar`);
- una red de Docker compartida con el Caddy de ERP-H, que suma un bloque `hermesf.ar` a su Caddyfile (TLS automático,
  compresión, `media/` servida directo);
- los secretos (la clave que cifra los secretos TOTP) en `/etc/hermesfar/env`, fuera del repo;
- el respaldo diario: `sqlite3 .backup` (seguro con el sitio andando) más una copia de `media/`, con 14 copias diarias
  y 8 semanales en el VPS, y **una copia fuera del VPS** (dónde, lo decide Hermes).

**El cambio de dominio, sin cortar el sitio de hoy:**

1. Se levanta v2 en `nuevo.hermesf.ar` y se prueba ahí. Las llaves se crean con `hermesf.ar` como dominio, así que las
   que Hermes cree en `nuevo.` siguen sirviendo después del cambio.
2. Con el OK de Hermes, se baja el TTL del DNS, se apunta `hermesf.ar` al VPS y Caddy saca el certificado.
3. Se apaga GitHub Pages. `main` queda como está hasta que Hermes diga.

La receta completa va a `docs/despliegue/` (chaska-despliegue) cuando el sitio ande en local.

**El presupuesto de velocidad:** el HTML del inicio, menos de 30 KB comprimido; el CSS, menos de 20 KB; cero
JavaScript en las páginas públicas salvo la paleta de búsqueda, que se carga al abrirla; dos fuentes precargadas
(Fraunces recortada a latín y a los ejes que se usan). El objetivo es que la primera pantalla se vea en menos de un
segundo en 4G desde Buenos Aires. Un VPS en Argentina o Chile ayuda (LatinCloud, el de la guía de ERP-H, los tiene).

## 9. Lo que decide Hermes

Ahora, para seguir:

1. **La dirección visual:** A, B, C o la recomendada (A con el inicio en bento).
2. **Los colores de los lomos:** por década (recomendado: se lee la edad de la biblioteca de un vistazo) o por país
   (Argentina tiene 373 de 553 libros, así que el estante queda casi de un solo color).
3. **Los agregados:** cuáles sí. Recomiendo todos menos la barra de progreso, que hoy no aplica a los PDF.

Antes de publicar (no frenan el trabajo):

4. El texto de la bajada del inicio.
5. Si el teléfono sigue en el sitio.
6. Los meses de los informes 13 a 16 y la fecha de la presentación de la UCA.
7. Qué dato de Series Macro va en el inicio, y si Series Macro puede publicar un JSON para eso.
8. Dónde va la copia del respaldo fuera del VPS.

## 10. Las vueltas

| # | Qué | Entrega |
| --- | --- | --- |
| 0 | Este plan y la maqueta | La validación de Hermes |
| 1 | La base: Astro, SQLite, la migración del contenido y las páginas públicas con la dirección elegida | Anda en local, con todo el contenido. Aviso al capitán |
| 2 | El acceso: llaves, respaldo, sesiones, invitaciones, roles y registro, con sus pruebas | Pruebas verdes |
| 3 | El panel: biblioteca (con préstamos e importación del Excel) y contenido (Markdown, CV, escritos, archivos, versiones) | Hermes puede cargar y editar en local |
| 4 | Los agregados, la velocidad, las pruebas de punta a punta y la revisión de seguridad | Informe de la revisión |
| 5 | La receta de despliegue y un ensayo con Docker en local | Aviso al capitán; el despliegue espera el VPS y el OK de Hermes |

Todo en la rama `v2`, sin tocar `main` ni GitHub Pages hasta que el VPS esté listo y Hermes lo diga. El repo es público:
ni secretos ni la base en git.
