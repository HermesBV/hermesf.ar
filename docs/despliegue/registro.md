# hermesf.ar: registro de despliegues

Una entrada por despliegue, la más nueva arriba. Lo que difirió de la receta se corrige en `receta.md` antes del
siguiente.

| Fecha | Quién | Entorno | Versión (commit) | Qué | Resultado | Duración | Lo que difirió de la receta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 22/12/2026 | el teniente «hermesf.ar» | ensayo local | `aa3a38d` | Instalación, versión rota con vuelta atrás automática, reversión a mano con base, respaldo y rotación | Bien | unos 5 minutos por instalación | El primer ensayo encontró que `readlink -f` daba una versión anterior inexistente en la primera instalación; arreglado. Se sumó `/salud` para que la prueba de humo compruebe la versión que responde |

## Valores para la reversión del cambio de dominio

Anotarlos antes de tocar el DNS (§6.3 de la receta):

| Registro | Valor anterior | TTL anterior |
| --- | --- | --- |
| `hermesf.ar` A | | |
| `www.hermesf.ar` | | |
