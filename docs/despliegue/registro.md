# hermesf.ar: registro de despliegues

Una entrada por despliegue, la más nueva arriba. Lo que difirió de la receta se corrige en `receta.md` antes del
siguiente.

| Fecha | Quién | Entorno | Versión (commit) | Qué | Resultado | Duración | Lo que difirió de la receta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 30/12/2026 | Hermes | producción (h-vps) | `89a8ce4` | Primera publicación en https://hermesf.ar y la migración única del sitio viejo (553 libros, 27 préstamos, 396 géneros) | Bien: certificado de Let's Encrypt, `/salud` con el commit y la vBiblioteca con los 553 libros (visto desde afuera) | — | — |
| 28/12/2026 | el teniente «hermesf.ar» | desarrollo (la base local de Hermes) | rama `v2` | El scraper contra la página real del IIEP publicó los informes 17 a 20; `scripts/aplicar-cambios-2812.ts` aplicó los textos de Hermes (descripción, palabras clave, CV, bajadas) | Bien | unos 2 minutos | — |
| 22/12/2026 | el teniente «hermesf.ar» | ensayo local | `aa3a38d` | Instalación, versión rota con vuelta atrás automática, reversión a mano con base, respaldo y rotación | Bien | unos 5 minutos por instalación | El primer ensayo encontró que `readlink -f` daba una versión anterior inexistente en la primera instalación; arreglado. Se sumó `/salud` para que la prueba de humo compruebe la versión que responde |

## El dominio

`hermesf.ar` no estaba registrado al 28/12/2026 (NIC Argentina sin datos, DNS sin respuesta). Anotar acá la fecha del
registro, la delegación a `ns1.vultr.com` y `ns2.vultr.com`, y la IP del VPS.

| Dato | Valor |
| --- | --- |
| Registro en NIC | |
| Delegación a Vultr | |
| IP del VPS | |
