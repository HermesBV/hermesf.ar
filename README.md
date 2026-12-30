# hermesf.ar

La web personal de Hermes Fernández: inicio, CV, escritos, presentaciones y la vBiblioteca, con un panel privado al
que se entra con llaves de acceso (passkeys) y al que otras personas llegan solo con un link de invitación.

- **La pila:** Astro en modo servidor (adaptador de Node), SQLite (`better-sqlite3`), llaves de acceso con
  SimpleWebAuthn, y Caddy delante en el VPS.
- **Lo que pidió Hermes:** `docs/directrices-hermes.md`.
- **El sitio anterior** (Quarto, publicado en GitHub Pages) está en `legado/`: es la fuente de la migración única
  (`scripts/migrar-legado.ts`) y se borra después de migrar producción.

## Andar en local

Hace falta Node 22 o más.

```
npm install
npm run migrar:legado    # carga legado/ en datos/hermesfar.db (la biblioteca, el CV, los escritos…), una vez
npm run admin:invitar     # imprime el link para crear la primera cuenta (vence en 30 minutos)
npm run dev               # http://localhost:4321
```

Abrí el link de la invitación en el mismo navegador (las llaves de acceso piden `localhost` o `https`) y creá tu llave.

Para probar como en producción:

```
npm run build
NODE_ENV=production HERMESFAR_CLAVE=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))") npm start
```

**Lo que pidió Hermes** (los textos, cómo se marcan las colaboraciones, el scraper, las alertas): en
`docs/directrices-hermes.md`. Leelo antes de cambiar textos o comportamientos.

**Los informes del IIEP:**
- `npm run informes:ver` muestra qué informes nuevos hay en la página del IIEP, sin tocar nada;
- `npm run informes` los baja, los verifica y los publica.

En el VPS lo hace solo un timer, una vez por mes.

**Las alertas:**
- `npm run alertas:probar` manda una prueba por los canales configurados (`docs/alertas.md`);
- `npm run vigilar` corre una vez la vigilancia.

**Los libros se cargan solo desde el panel:** no hay importador de planillas (Hermes, 30/12/2026).

## Las variables de entorno

| Variable | Qué es | En local |
| --- | --- | --- |
| `HERMESFAR_DATOS` | La carpeta de la base y de los archivos subidos | `./datos` |
| `HERMESFAR_ORIGEN` | Los orígenes públicos, separados por coma; el primero es el canónico | `http://localhost:4321` |
| `HERMESFAR_RP_ID` | El dominio de las llaves de acceso | el del primer origen |
| `HERMESFAR_CLAVE` | 32 bytes en base64 que cifran los secretos TOTP; obligatoria en producción | se genera en `datos/clave-local` |
| `HERMESFAR_DETRAS_DE_PROXY` | `1` detrás de Caddy, para tomar la IP de `X-Forwarded-For` | — |

La base, los archivos y las claves **nunca van a git**: el repo es público.

## Pruebas

```
npm run test:todo         # compila y corre todo: los flujos de acceso y el servidor compilado
```

- `tests/acceso.test.ts`: invitaciones, llaves de acceso (con un autenticador en software, `tests/llavero.ts`), el
  respaldo con contraseña y código, los códigos de recuperación, el límite de intentos y las sesiones.
- `tests/contenido.test.ts`: la biblioteca del panel (alta, edición, baja, géneros, préstamos y las personas a las que
  se les presta), los textos con versiones, el CV, las obras, y que el Markdown y las subidas no dejen pasar nada
  peligroso.
- `tests/migrar-legado.test.ts`: la migración única del sitio viejo, y que repetirla no duplica nada.
- `tests/servidor.test.ts`: contra el servidor en modo producción, los permisos de cada rol en cada pantalla, el origen
  y el token de los formularios, las cabeceras de seguridad, que lo guardado se vea en la próxima visita y que lo
  público nunca muestre a quién se prestó un libro.
- `tests/e2e/llaves-navegador.mjs`: en un Chrome real sin pantalla, con su autenticador virtual. Acepta una invitación,
  sale, vuelve a entrar con la llave y recorre el panel (sin errores ni desbordes en el teléfono). Se corre a mano con
  el servidor andando (ver el encabezado del archivo).

## El panel

| Sección | Quién | Qué |
| --- | --- | --- |
| Biblioteca | casilla Biblioteca | Cargar, editar (con el género), borrar (con deshacer) y buscar libros; «Leyendo ahora» (Contenido) |
| Préstamos | casilla Préstamos | A quién (sugiere los nombres ya cargados) y desde cuándo; anotar que volvió; cada persona con su historial |
| Contenido | admin | Los textos en Markdown con vista previa y versiones, los datos de contacto, la foto, el CV y las imágenes |
| Escritos | admin | Subir PDF y presentaciones, editarlos, ocultarlos o borrarlos |
| Personas | admin | Invitar con un link de un solo uso, anular invitaciones, quitar el acceso |
| Seguridad | todos | Llaves, respaldo, códigos de recuperación, sesiones; el registro de accesos (admin) |

## Dónde está cada cosa

| Ruta | Qué es |
| --- | --- |
| `src/pages/` | Las páginas y la API (`api/acceso/` pública, `api/privada/` con sesión) |
| `src/lib/db.ts`, `src/lib/esquema.ts` | La base y sus migraciones |
| `src/lib/contenido.ts` | Lo que leen las páginas públicas |
| `src/lib/acceso/` | Sesiones, llaves, respaldo, invitaciones, usuarios, registro y límite de intentos; `flujos.ts` los une |
| `src/lib/cache.ts`, `src/middleware.ts` | La caché de páginas (se vacía al guardar), la sesión, el origen, los permisos y las cabeceras |
| `src/styles/identidad.css` | Los tokens de diseño (colores, tipografía, espacios), en un solo archivo |
| `scripts/` | La migración única del sitio viejo, la invitación del primer administrador, los informes, las alertas y los respaldos |
