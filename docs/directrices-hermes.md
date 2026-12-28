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
  preguntarse si hace falta. No aplica todavía a las pantallas de acceso (ingreso, invitación, seguridad), que se
  revisan con Hermes más adelante.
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
  `scripts/informes.ts`, `hermesfar-informes.timer` (el 15 de cada mes).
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

## vBiblioteca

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

- **Los accesos** (cómo entra Hermes, las invitaciones) se revisan con él más adelante: no se cambian por ahora
  (28/12/2026).
- **El servidor se llama `h-vps`**, que es su nombre en Vultr, y ese es su único atajo de ssh. Nunca «vps» (28/12/2026;
  Hermes: «vps no debiera ser el atajo, tendría q ser solo h-vps q es su nombre»). Los scripts de `deploy/` lo usan por
  omisión. Su IP no va en el repo.
- **El usuario de administración en `h-vps` es `fisterra`**, con `sudo` y contraseña; lo eligió Hermes al crearlo
  (28/12/2026). El usuario del servicio sigue siendo `hermesfar`.
- **Nadie publica sin Hermes:** el despliegue corre con `sudo` en el VPS, y sudo le pide su contraseña
  (`deploy/publicar.sh`, 28/12/2026). → `docs/despliegue/receta.md`.
