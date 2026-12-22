# hermesf.ar v2: revisión de seguridad

**Fecha:** 22/12/2026 · **Sobre:** la rama `v2` a partir del commit `a9abd3e` · **Quién:** el teniente de la tripulación
«hermesf.ar», con una revisión independiente de un agente que leyó el código sin las conclusiones del teniente.

**El resultado:** no hay hallazgos altos. Había dos medios y siete bajos, y están todos arreglados y con prueba. Quedan
tres riesgos aceptados, anotados al final. El sitio está listo para el VPS desde el lado de la seguridad.

## Lo que se revisó

- **Acceso:** sesiones, cookies, llaves de acceso (WebAuthn), contraseña con código TOTP, códigos de recuperación,
  límite de intentos, reautenticación e invitaciones.
- **Permisos:** cada página y cada acción del panel, por rol (admin, editor, visitante).
- **Ataques web:** CSRF, XSS (Markdown, nombres de archivo, QR, mensajes), redirección abierta, inyección SQL y de
  cabeceras, recorrido de rutas al servir archivos.
- **Subidas:** tipo de archivo, tamaño, el lector de Excel (ZIP) y archivos bomba.
- **Disponibilidad:** pedidos grandes o en ráfaga, la caché, el registro de accesos.
- **Datos personales:** que lo público nunca muestre a quién se prestó un libro; secretos y datos en el repo (es público).
- **Dependencias:** `npm audit`.

## Hallazgos y arreglos

| # | Gravedad | Hallazgo | Arreglo | Prueba |
| --- | --- | --- | --- | --- |
| 1 | Media | **Agregar una llave no pedía reautenticación.** Con la sesión abierta (una compu sin bloquear, una cookie robada), alguien sumaba su llave, con ella pasaba cualquier reautenticación y podía invitar admins, borrar las llaves de Hermes o cambiar el respaldo | Agregar una llave pide haber confirmado la identidad en los últimos 10 minutos, en los dos pasos | `servidor.test.ts`: «agregar una llave pide haber confirmado la identidad» |
| 2 | Media | **Cuerpos de hasta 1 GiB sin haber entrado.** El adaptador de Node acepta 1 GiB por omisión y los formularios se leen enteros en memoria: unos pocos pedidos grandes tiraban el proceso | Tope de 45 MB en el adaptador y, antes de leer, 256 KB por ruta (45 MB solo en las de subida); sin largo declarado, 411. Caddy pone los mismos topes | «un cuerpo grande se rechaza antes de leerlo» |
| 3 | Baja | La IP del registro y del límite salía de la **primera** entrada de X-Forwarded-For, que puede inventar el visitante si algo delante confía en ella | Se toma la **última** (la que agrega Caddy), y Caddy reemplaza la cabecera por la IP real | «la IP del registro es la que agrega Caddy» |
| 4 | Baja | **Carrera en el límite de contraseñas:** una ráfaga de pedidos simultáneos pasaba entera el control antes de que se anotara el primer fallo, y encolaba muchos argon2 a la vez | Cada intento ocupa un lugar en memoria por IP y por usuario (máximo 2 a la vez) antes de esperar a argon2; a lo sumo 2 argon2 simultáneos en todo el sitio | «una ráfaga de contraseñas simultáneas no pasa entera el límite» |
| 5 | Baja | Cualquiera podía **bloquear el respaldo de Hermes** con 5 contraseñas falsas a su nombre de usuario | Por usuario el umbral es el doble que por IP (10 en 15 minutos, 30 por hora); la llave de acceso no se frena nunca por usuario | «frena después de cinco contraseñas mal» |
| 6 | Baja | Un `%` suelto en la ruta daba **500** y una traza en el log por pedido | La decodificación no tira error | «un % suelto en la ruta no da 500» |
| 7 | Baja | Se podía **vaciar la caché** pidiendo `?x=1`, `?x=2`… | La clave de la caché lleva solo los parámetros que usa cada página, y se descarta lo menos usado | «parámetros inventados no crean entradas nuevas» |
| 8 | Baja | Un link con `?aviso=…` mostraba **un mensaje cualquiera con cara de aviso oficial** del panel (phishing; no era XSS) | El aviso viaja en una cookie de un solo uso que pone el servidor | «un ?aviso= en el link no se muestra» |
| 9 | Baja | Las **invitaciones** de un admin al que se le quitó el acceso seguían sirviendo | Quitar el acceso anula las invitaciones sin usar de esa persona | «sus invitaciones sin usar dejan de servir» |

**También se endureció:**
- los datos de un alta a medio hacer (secreto TOTP, hash de la contraseña, token) se guardan cifrados;
- borrar una llave o cambiar el respaldo cierra las otras sesiones;
- abrir un link de invitación viejo no cuenta como intento fallido;
- tope de 5.000 desafíos vivos, para que pedir opciones sin haber entrado no llene la base;
- el registro de accesos se poda al año;
- `pdftotext` corre fuera de la transacción;
- la hoja de un Excel tiene tope de tamaño;
- en producción, el sitio no arranca sin `HERMESFAR_ORIGEN`;
- la prueba de humo del despliegue comprueba que responda la versión nueva (`/salud`).

**Fallas encontradas antes, en el desarrollo** (ya arregladas y con prueba):
- un XSS reflejado: el QR del respaldo volvía por el formulario y se mostraba como HTML;
- la salida no borraba la cookie `__Host-` en el navegador;
- guardar un préstamo desde la lista borraba su nota.

## Lo que se revisó y está bien

- **Sesión:**
  - cookie `__Host-` con HttpOnly, Secure y SameSite=Lax; la base guarda solo el hash del id;
  - vence a los 14 días sin uso o a los 30 en total;
  - quitarle el acceso a alguien cierra sus sesiones en el acto.
- **CSRF:**
  - toda escritura exige Origin (o Sec-Fetch-Site) del propio sitio;
  - además, el token de la sesión, comparado en tiempo constante;
  - salir es solo por POST con token.
- **Llaves de acceso:**
  - orígenes y dominio fijos, verificación del usuario obligatoria;
  - desafío de un solo uso y con tipo, y una llave clonada (contador que vuelve atrás) se rechaza;
  - la reautenticación queda atada a la persona.
- **Invitaciones:**
  - token de 256 bits, del que se guarda solo el hash;
  - se consumen en la misma transacción que crea la cuenta: dos personas con el mismo link no entran las dos;
  - un link vencido, usado, anulado o inventado da el mismo mensaje.
- **Respaldo:**
  - argon2id con los parámetros de OWASP, y un hash de igual costo aunque el usuario no exista;
  - el TOTP no se reusa;
  - los códigos de recuperación se guardan con HMAC y son de un solo uso.
- **Permisos:**
  - cada página y cada acción comprueba el rol en el servidor;
  - un editor no llega a textos, CV, escritos, imágenes, importación, personas ni registro, aunque arme el pedido a mano.
- **XSS:**
  - Astro escapa todo;
  - el Markdown pasa por una lista blanca (sin scripts, eventos ni `javascript:`);
  - la CSP no admite nada en línea.
- **Archivos:**
  - el tipo se reconoce por el contenido (nunca SVG ni HTML), con tope de 40 MB;
  - se sirven por un nombre sha256 con una expresión estricta: sin recorrido de rutas;
  - el lector de Excel tiene tope de descompresión.
- **SQL:** todo con parámetros; la búsqueda de texto se sanea.
- **Datos personales:**
  - lo público nunca consulta a quién se prestó ni las notas;
  - el repo no tiene la base, claves ni datos privados (`.gitignore` y `git ls-files` revisados).

## Riesgos aceptados

| Riesgo | Por qué se acepta | Qué haría falta para cerrarlo |
| --- | --- | --- |
| `npm audit`: 5 alertas moderadas en `css-what`, que llega por `astro` → `svgo` → `css-select` | `svgo` solo procesa al compilar los SVG del propio código; el sitio rechaza toda subida SVG. No hay arreglo sin cambiar de versión mayor de Astro | Actualizar Astro cuando su `svgo` traiga `css-what` 8.1 o más; mirar `npm audit` en cada despliegue |
| `/media/<sha256>` sirve cualquier archivo subido, también el de una obra oculta o borrada | Solo se llega sabiendo el sha256 (256 bits): funciona como un link secreto. Lo oculto no aparece en ninguna página | Si alguna vez se suben archivos privados, servirlos por una ruta con sesión |
| El límite por usuario permite frenar a propósito el respaldo de alguien (con 10 intentos en 15 minutos) | La llave de acceso, que es la entrada principal, no se frena por usuario; el freno dura 15 minutos | Si molesta, pasar a un usuario no adivinable para el respaldo |
