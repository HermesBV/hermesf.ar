# Géneros y subgéneros de la biblioteca

Hermes pidió (30/12/2026) el género y el subgénero de cada libro. Este es el vocabulario: cerrado y en castellano.
El panel ofrece solo estos valores; para sumar uno, se agrega acá y en `src/lib/generos.ts`, que es la misma lista.

## El criterio

- **Género:** la disciplina o el campo del libro, o sea, en qué estante lo buscaría Hermes. Uno por libro.
- **Subgénero:** la especialidad dentro de ese género. Hasta dos por libro (`subgenero` y `subgenero2`), siempre de la
  lista de su género. El segundo es optativo: va solo si el libro cae de lleno en dos especialidades.
- Se clasifica lo que el libro **es**, no quién lo escribió. Una novela de un sociólogo es Literatura. Un ensayo de un
  novelista sobre política es Política.
- En la literatura, el primer subgénero es la forma (novela, cuento, poesía, teatro, historieta). El segundo es el tipo
  de relato, si lo tiene: ciencia ficción, policial, fantástico, humor o histórica.
- Una revista va al género de su contenido (por ejemplo, *Realidad Económica* va a Economía).
- Las memorias, las biografías y la investigación periodística van a «Periodismo y no ficción», salvo que su tema sea
  de lleno otro campo. Por ejemplo, la historia de un período va a Historia.

## La lista

| Género | Subgéneros |
|---|---|
| Literatura | Novela · Cuento · Poesía · Teatro · Historieta · Antología · Ensayo · Epistolario · Ciencia ficción · Policial y suspenso · Fantástico y terror · Humor · Histórica |
| Sociología | Teoría sociológica · Estructura social y desigualdad · Trabajo y empleo · Ciudad y territorio · Violencia y delito · Género y familia · Cultura y vida cotidiana · Migraciones · Organizaciones · Antropología · Metodología |
| Economía | Teoría económica · Economía política · Macroeconomía · Desarrollo · Economía argentina · Economía latinoamericana · Historia económica · Finanzas · Economía laboral · Economía social y cooperativismo · Agro y ambiente |
| Política | Teoría política · Marxismo y socialismo · Peronismo · Política argentina · Política latinoamericana · Movimientos sociales · Derechos humanos · Imperialismo y relaciones internacionales · Estado y políticas públicas |
| Historia | Historia argentina · Historia latinoamericana · Historia universal · Historia del siglo XX · Historia antigua · Historia de las ideas |
| Filosofía | Historia de la filosofía · Filosofía contemporánea · Epistemología · Filosofía del lenguaje · Ética · Estética |
| Psicología | Psicoanálisis · Psicología social · Grupos y vínculos · Psicología cognitiva · Salud mental · Divulgación y autoayuda |
| Comunicación | Teoría de la comunicación · Medios y periodismo · Comunicación institucional · Semiótica y lingüística · Opinión pública y propaganda · Tecnología y redes · Cine y audiovisual |
| Educación | Pedagogía · Educación popular · Capacitación y gestión |
| Ciencia | Estadística y datos · Divulgación científica · Historia de la ciencia · Ciencias naturales · Matemática |
| Arte | Cine · Artes visuales · Artes escénicas · Música · Teoría del arte |
| Religión y espiritualidad | Religión · Espiritualidad |
| Periodismo y no ficción | Investigación periodística · Crónica · Biografía · Memorias y testimonio |

## Cómo se cargó

La primera carga se hizo el 30/12/2026, libro por libro, con una fuente para cada libro:

- **los libros 1 a 221:** una búsqueda en la web (la editorial, librerías, Google Books, Wikipedia, bibliotecas);
- **del 222 en adelante:** la ficha de Open Library, porque se terminó el cupo de búsquedas y Google Books dejó de
  contestar. Se consultó a una por segundo.

Cada libro quedó con la fuente (una URL) y la confianza: **alta**, **media** o **baja**.

| Confianza | Libros | Qué quiere decir | Qué se hizo |
|---|---|---|---|
| Alta | 270 | La fuente es la del libro y dice qué es | Se carga |
| Media | 126 | La fuente es la del libro, pero el encaje en la lista se puede discutir | Se carga |
| Baja | 157 | No se encontró el libro, la fuente es de otro, o no se sabe qué es | Queda sin género (NULL) |

Los de confianza media y baja están en `docs/biblioteca-generos-pendientes.md`. Los de baja traen una propuesta, que es
solo una pista. Hermes los decide desde el panel. Los datos llegaron a producción con la migración del 30/12/2026
(`legado/bds/generos.csv`, con la fuente de cada libro, queda en el historial de git). Desde entonces, el género se edita
solo desde el panel.
