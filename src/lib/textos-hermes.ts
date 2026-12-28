/**
 * Los textos que dictó Hermes (28/12/2026), en un solo lugar: los usan la importación del sitio viejo
 * (scripts/importar-legado.ts) y la actualización de una base que ya existe (scripts/aplicar-cambios-2812.ts). Hermes
 * los puede cambiar después desde el panel. Las directrices: docs/directrices-hermes.md.
 */

/** La descripción del inicio, textual. */
export const DESCRIPCION = "Consultoría de Ciberseguridad en Ch'aska y Coordinador de Datos del área Macro del IIEP (FCE-UBA)";

/** Las palabras clave arriba del nombre: «Ciberseguridad» va después de «Datos». */
export const VOLANTA = 'Sociología · Economía · Datos · Ciberseguridad';

/** La entrada de la experiencia que no estaba en el CV viejo: va primera en «Experiencia laboral». */
export const CV_CHASKA = { titulo: 'Consultoría en Ciberseguridad', lugar: "Ch'aska", periodo: 'Octubre 2026 – actualidad', detalle: '' };

/** Las bajadas de las páginas: lo justo (Hermes pidió menos texto aclaratorio). */
export const BAJADAS: Record<string, [string, string]> = {
	inicio: ['Hermes Fernández', DESCRIPCION],
	vbiblioteca: ['Los libros de mi casa', 'Los que tienen la cinta están prestados.'],
	escritos: ['Escritos', ''],
	presentaciones: ['Presentaciones', ''],
	cv: ['Currículum', ''],
};
