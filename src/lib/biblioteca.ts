/**
 * La biblioteca vista desde el panel: alta, edición, baja (con deshacer), géneros, préstamos y las personas a las que
 * se les presta. Todo cambio pasa por `escribirContenido`, así la página pública se actualiza en la próxima visita.
 *
 * Cada préstamo apunta a una persona (`prestatarios`). Al prestar se escribe el nombre: si ya está (sin distinguir
 * mayúsculas ni espacios de más), se usa esa persona; si no, se crea. Los préstamos y las personas no se borran por
 * tiempo (Hermes, 30/12/2026: «quiero registro de qué le presté a alguien»).
 */

import { ahora, db, escribirContenido } from './db.ts';
import { normalizar } from './texto.ts';
import { validarClasificacion, type Clasificacion } from './generos.ts';
import type { Base } from './db.ts';
import type { Resultado } from './acceso/tipos.ts';

export type DatosLibro = Clasificacion & { titulo: string; autor: string; editorial: string; anio: number | null; pais: string; notas: string };

/** Un préstamo. `a_quien` es el nombre de la persona (vacío si falta anotarlo). */
export type Prestamo = { id: number; libro_id: number; prestatario_id: number | null; a_quien: string; desde: string | null; hasta: string | null; nota: string };

export type LibroPanel = DatosLibro & {
	id: number;
	creado_en: string;
	actualizado_en: string | null;
	borrado_en: string | null;
	prestamo: Prestamo | null;
};

const LARGOS = { titulo: 300, autor: 300, editorial: 200, pais: 80, notas: 2000 } as const;

const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Valida lo que llega de un formulario. */
export const validarLibro = (f: { get: (k: string) => unknown }): Resultado<DatosLibro> => {
	const titulo = texto(f.get('titulo'), LARGOS.titulo);
	if (!titulo) return { ok: false, error: 'El título no puede quedar vacío.' };
	const anioTexto = texto(f.get('anio'), 10);
	let anio: number | null = null;
	if (anioTexto) {
		anio = Number(anioTexto);
		if (!Number.isInteger(anio) || anio < 1400 || anio > new Date().getFullYear() + 1) return { ok: false, error: 'El año tiene que ser un número de cuatro cifras (o quedar vacío).' };
	}
	const notas = typeof f.get('notas') === 'string' ? String(f.get('notas')).trim().slice(0, LARGOS.notas) : '';
	const clasificacion = validarClasificacion(texto(f.get('genero'), 80), texto(f.get('subgenero'), 80), texto(f.get('subgenero2'), 80));
	if (!clasificacion.ok) return clasificacion;
	return { ok: true, valor: { titulo, autor: texto(f.get('autor'), LARGOS.autor), editorial: texto(f.get('editorial'), LARGOS.editorial), anio, pais: texto(f.get('pais'), LARGOS.pais), notas, ...clasificacion.valor } };
};

export const validarFecha = (v: unknown): string | null => {
	const t = typeof v === 'string' ? v.trim() : '';
	return /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t)) ? t : null;
};

export const hoy = (): string => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

// --- Lectura --------------------------------------------------------------------------------------------------

const CAMPOS_PRESTAMO = "p.id, p.libro_id, p.prestatario_id, COALESCE(q.nombre, '') AS a_quien, p.desde, p.hasta, p.nota";
const SELECT_PRESTAMO = `SELECT ${CAMPOS_PRESTAMO} FROM prestamos p LEFT JOIN prestatarios q ON q.id = p.prestatario_id`;

const prestamoAbierto = (id: number): Prestamo | null =>
	(db().prepare(`${SELECT_PRESTAMO} WHERE p.libro_id = ? AND p.hasta IS NULL`).get(id) as Prestamo | undefined) ?? null;

export const libroPanel = (id: number): LibroPanel | null => {
	const l = db().prepare('SELECT id, titulo, autor, editorial, anio, pais, notas, genero, subgenero, subgenero2, creado_en, actualizado_en, borrado_en FROM libros WHERE id = ?').get(id) as Omit<LibroPanel, 'prestamo'> | undefined;
	return l ? { ...l, prestamo: prestamoAbierto(id) } : null;
};

export const historialPrestamos = (id: number): Prestamo[] =>
	db().prepare(`${SELECT_PRESTAMO} WHERE p.libro_id = ? ORDER BY COALESCE(p.desde, p.hasta) DESC, p.id DESC`).all(id) as Prestamo[];

/** Búsqueda del panel (con FTS, sin tildes): los últimos cargados si no hay búsqueda. */
export const buscarLibros = (q: string, opciones: { borrados?: boolean; limite?: number } = {}): LibroPanel[] => {
	const limite = opciones.limite ?? 50;
	const filtroBorrado = opciones.borrados ? 'l.borrado_en IS NOT NULL' : 'l.borrado_en IS NULL';
	const palabras = normalizar(q).replace(/[^a-z0-9ñ\s]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 8);
	const filas = (palabras.length
		? db().prepare(`SELECT l.id FROM libros_busqueda b JOIN libros l ON l.id = b.rowid WHERE libros_busqueda MATCH ? AND ${filtroBorrado} ORDER BY rank LIMIT ?`)
			.all(palabras.map((p) => `"${p}"*`).join(' '), limite)
		: db().prepare(`SELECT l.id FROM libros l WHERE ${filtroBorrado} ORDER BY COALESCE(l.borrado_en, l.actualizado_en, l.creado_en) DESC, l.id DESC LIMIT ?`).all(limite)) as Array<{ id: number }>;
	return filas.map((f) => libroPanel(f.id)!).filter(Boolean);
};

export type PrestamoListado = Prestamo & { titulo: string; autor: string };

export const prestamosAbiertos = (): PrestamoListado[] =>
	db().prepare(`SELECT ${CAMPOS_PRESTAMO}, l.titulo, l.autor FROM prestamos p JOIN libros l ON l.id = p.libro_id LEFT JOIN prestatarios q ON q.id = p.prestatario_id
		WHERE p.hasta IS NULL AND l.borrado_en IS NULL ORDER BY p.prestatario_id IS NULL DESC, p.desde DESC, l.titulo`).all() as PrestamoListado[];

/** Los valores que ya existen, para sugerir al cargar (autores, editoriales, países). */
export const sugerencias = (columna: 'autor' | 'editorial' | 'pais', limite = 400): string[] =>
	(db().prepare(`SELECT ${columna} AS v, COUNT(*) AS n FROM libros WHERE borrado_en IS NULL AND ${columna} <> '' GROUP BY ${columna} ORDER BY n DESC LIMIT ?`).all(limite) as Array<{ v: string }>).map((f) => f.v);

export const ultimosCargados = (dias = 31): number =>
	(db().prepare('SELECT COUNT(*) AS n FROM libros WHERE borrado_en IS NULL AND creado_en > ?').get(new Date(Date.now() - dias * 86400 * 1000).toISOString()) as { n: number }).n;

// --- Escritura ------------------------------------------------------------------------------------------------

/** Un nombre como se guarda: sin espacios de más, hasta 120 caracteres. */
export const limpiarNombre = (nombre: string): string => texto(nombre, 120);

/** La forma de comparar nombres: sin espacios de más y sin distinguir mayúsculas, también las con tilde («Álvaro»). */
const comoNombre = (nombre: string): string => limpiarNombre(nombre).toLocaleLowerCase('es');

/**
 * La persona con ese nombre, sin distinguir mayúsculas (SQLite solo las distingue en ASCII: la comparación se hace
 * acá). Son pocas: se recorren todas. `salvo` deja afuera a una (para renombrar).
 */
const prestatarioLlamado = (b: Base, nombre: string, salvo = 0): number | null => {
	const buscado = comoNombre(nombre);
	const filas = b.prepare('SELECT id, nombre FROM prestatarios WHERE id <> ?').all(salvo) as Array<{ id: number; nombre: string }>;
	return filas.find((f) => comoNombre(f.nombre) === buscado)?.id ?? null;
};

/** La persona con ese nombre; si no está, la crea. Adentro de una transacción. */
const prestatarioPara = (b: Base, nombre: string, usuarioId: number | null): number =>
	prestatarioLlamado(b, nombre) ?? Number(b.prepare('INSERT INTO prestatarios (nombre, creado_por) VALUES (?, ?)').run(nombre, usuarioId).lastInsertRowid);

/**
 * Una persona que quedó sin ningún préstamo porque se corrigió el nombre en el único que tenía (un error de tipeo) se
 * saca: no tiene historial que guardar. Las que tienen préstamos no se borran nunca.
 */
const sacarSiQuedoVacio = (b: Base, id: number | null): void => {
	if (id) b.prepare('DELETE FROM prestatarios WHERE id = ? AND NOT EXISTS (SELECT 1 FROM prestamos WHERE prestatario_id = ?)').run(id, id);
};

/** Carga un libro. Sin género, queda sin clasificar. */
export const crearLibro = (d: Omit<DatosLibro, keyof Clasificacion> & Partial<Clasificacion>, usuarioId: number, prestadoA = ''): number =>
	escribirContenido((b) => {
		const id = Number(b.prepare('INSERT INTO libros (titulo, autor, editorial, anio, pais, notas, genero, subgenero, subgenero2, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
			.run(d.titulo, d.autor, d.editorial, d.anio, d.pais, d.notas, d.genero ?? null, d.subgenero ?? null, d.subgenero2 ?? null, usuarioId).lastInsertRowid);
		const quien = limpiarNombre(prestadoA);
		if (quien) b.prepare('INSERT INTO prestamos (libro_id, prestatario_id, desde, creado_por) VALUES (?, ?, ?, ?)').run(id, prestatarioPara(b, quien, usuarioId), hoy(), usuarioId);
		return id;
	});

export const editarLibro = (id: number, d: DatosLibro, usuarioId: number): boolean =>
	escribirContenido((b) => b.prepare(`UPDATE libros SET titulo = ?, autor = ?, editorial = ?, anio = ?, pais = ?, notas = ?, genero = ?, subgenero = ?, subgenero2 = ?,
		actualizado_en = ?, actualizado_por = ? WHERE id = ? AND borrado_en IS NULL`)
		.run(d.titulo, d.autor, d.editorial, d.anio, d.pais, d.notas, d.genero, d.subgenero, d.subgenero2, ahora(), usuarioId, id).changes === 1);

/** Borrar es marcar: se puede deshacer desde la lista de borrados. */
export const borrarLibro = (id: number, usuarioId: number): boolean =>
	escribirContenido((b) => b.prepare('UPDATE libros SET borrado_en = ?, actualizado_por = ? WHERE id = ? AND borrado_en IS NULL').run(ahora(), usuarioId, id).changes === 1);

export const restaurarLibro = (id: number, usuarioId: number): boolean =>
	escribirContenido((b) => b.prepare('UPDATE libros SET borrado_en = NULL, actualizado_en = ?, actualizado_por = ? WHERE id = ? AND borrado_en IS NOT NULL').run(ahora(), usuarioId, id).changes === 1);

export const prestar = (libroId: number, aQuien: string, desde: string | null, nota: string, usuarioId: number): Resultado<number> => {
	const quien = limpiarNombre(aQuien);
	if (!quien) return { ok: false, error: 'Escribí a quién se lo prestaste.' };
	const libro = libroPanel(libroId);
	if (!libro || libro.borrado_en) return { ok: false, error: 'Ese libro no está.' };
	if (libro.prestamo) return { ok: false, error: 'Ese libro ya está prestado: anotá primero que volvió.' };
	return { ok: true, valor: escribirContenido((b) => Number(b.prepare('INSERT INTO prestamos (libro_id, prestatario_id, desde, nota, creado_por) VALUES (?, ?, ?, ?, ?)')
		.run(libroId, prestatarioPara(b, quien, usuarioId), desde ?? hoy(), nota.trim().slice(0, 300), usuarioId).lastInsertRowid)) };
};

/** Edita un préstamo abierto. Sin `nota` (null), la deja como estaba. */
export const editarPrestamo = (prestamoId: number, aQuien: string, desde: string | null, nota: string | null, usuarioId: number | null = null): boolean => {
	const quien = limpiarNombre(aQuien);
	if (!quien) return false;
	return escribirContenido((b) => {
		const abierto = b.prepare('SELECT prestatario_id FROM prestamos WHERE id = ? AND hasta IS NULL').get(prestamoId) as { prestatario_id: number | null } | undefined;
		if (!abierto) return false;
		const cambio = b.prepare('UPDATE prestamos SET prestatario_id = ?, desde = ?, nota = COALESCE(?, nota) WHERE id = ? AND hasta IS NULL')
			.run(prestatarioPara(b, quien, usuarioId), desde, nota === null ? null : nota.trim().slice(0, 300), prestamoId).changes === 1;
		sacarSiQuedoVacio(b, abierto.prestatario_id);
		return cambio;
	});
};

export const devolver = (prestamoId: number, cuando: string | null = null): boolean =>
	escribirContenido((b) => b.prepare('UPDATE prestamos SET hasta = ? WHERE id = ? AND hasta IS NULL').run(cuando ?? hoy(), prestamoId).changes === 1);

export const marcarLeyendo = (libroId: number | null): void => {
	escribirContenido((b) => {
		if (libroId) b.prepare("INSERT INTO ajustes (clave, valor) VALUES ('leyendo', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor").run(String(libroId));
		else b.prepare("DELETE FROM ajustes WHERE clave = 'leyendo'").run();
	});
};

// --- Las personas a las que se les presta ------------------------------------------------------------------------

export type Prestatario = { id: number; nombre: string; nota: string; creado_en: string; prestados: number; total: number; ultimo: string | null };

export type PrestamoDePersona = Prestamo & { titulo: string; autor: string; libro_borrado: boolean };

const SELECT_PRESTATARIO = `SELECT q.id, q.nombre, q.nota, q.creado_en,
	(SELECT COUNT(*) FROM prestamos p WHERE p.prestatario_id = q.id AND p.hasta IS NULL) AS prestados,
	(SELECT COUNT(*) FROM prestamos p WHERE p.prestatario_id = q.id) AS total,
	(SELECT MAX(COALESCE(p.hasta, p.desde)) FROM prestamos p WHERE p.prestatario_id = q.id) AS ultimo
	FROM prestatarios q`;

/** Todas las personas: primero las que tienen libros ahora, después por nombre. */
export const prestatarios = (): Prestatario[] =>
	(db().prepare(`${SELECT_PRESTATARIO}`).all() as Prestatario[])
		.sort((a, b) => Number(b.prestados > 0) - Number(a.prestados > 0) || normalizar(a.nombre).localeCompare(normalizar(b.nombre), 'es'));

export const prestatario = (id: number): Prestatario | null =>
	(db().prepare(`${SELECT_PRESTATARIO} WHERE q.id = ?`).get(id) as Prestatario | undefined) ?? null;

/** Los nombres ya cargados, para sugerirlos mientras se escribe. */
export const nombresPrestatarios = (): string[] =>
	(db().prepare('SELECT nombre FROM prestatarios').all() as Array<{ nombre: string }>).map((f) => f.nombre)
		.sort((a, b) => normalizar(a).localeCompare(normalizar(b), 'es'));

/** El historial de una persona: qué se le prestó, desde cuándo y cuándo volvió. Lo abierto primero. */
export const historialDe = (prestatarioId: number): PrestamoDePersona[] =>
	(db().prepare(`SELECT p.id, p.libro_id, p.prestatario_id, q.nombre AS a_quien, p.desde, p.hasta, p.nota, l.titulo, l.autor, l.borrado_en IS NOT NULL AS libro_borrado
		FROM prestamos p JOIN libros l ON l.id = p.libro_id JOIN prestatarios q ON q.id = p.prestatario_id
		WHERE p.prestatario_id = ? ORDER BY p.hasta IS NOT NULL, COALESCE(p.hasta, p.desde) DESC, p.id DESC`).all(prestatarioId) as Array<Omit<PrestamoDePersona, 'libro_borrado'> & { libro_borrado: number }>)
		.map((p) => ({ ...p, libro_borrado: p.libro_borrado === 1 }));

/** Cambia el nombre o la nota de una persona. Si el nombre nuevo ya es de otra, no lo cambia: eso es unirlas. */
export const editarPrestatario = (id: number, nombreCrudo: string, notaCruda: string): Resultado<void> => {
	const nombre = limpiarNombre(nombreCrudo);
	if (!nombre) return { ok: false, error: 'El nombre no puede quedar vacío.' };
	const otra = prestatarioLlamado(db(), nombre, id);
	if (otra) return { ok: false, error: `Ya hay otra persona que se llama «${nombre}». Si son la misma, unilas.` };
	const cambio = escribirContenido((b) => b.prepare('UPDATE prestatarios SET nombre = ?, nota = ? WHERE id = ?').run(nombre, notaCruda.trim().slice(0, 500), id).changes);
	return cambio === 1 ? { ok: true, valor: undefined } : { ok: false, error: 'Esa persona no está.' };
};

/**
 * Une dos personas que son la misma: los préstamos de `desdeId` pasan a `enId` y `desdeId` desaparece. Lo decide
 * Hermes, nunca el sistema solo.
 */
export const unirPrestatarios = (desdeId: number, enId: number): boolean => {
	if (desdeId === enId) return false;
	return escribirContenido((b) => {
		const ambas = b.prepare('SELECT COUNT(*) AS n FROM prestatarios WHERE id IN (?, ?)').get(desdeId, enId) as { n: number };
		if (ambas.n !== 2) return false;
		const nota = (b.prepare('SELECT nota FROM prestatarios WHERE id = ?').get(desdeId) as { nota: string }).nota;
		b.prepare('UPDATE prestamos SET prestatario_id = ? WHERE prestatario_id = ?').run(enId, desdeId);
		if (nota) b.prepare("UPDATE prestatarios SET nota = trim(nota || char(10) || ?) WHERE id = ?").run(nota, enId);
		b.prepare('DELETE FROM prestatarios WHERE id = ?').run(desdeId);
		return true;
	});
};

/** La distancia de edición entre dos textos cortos (para los nombres parecidos). */
const distancia = (a: string, b: string): number => {
	let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const fila = [i];
		for (let j = 1; j <= b.length; j++) fila[j] = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		previa = fila;
	}
	return previa[b.length];
};

/**
 * Los pares de nombres que parecen la misma persona escrita distinto: iguales sin tildes ni puntos, uno empieza con el
 * otro («Martín» y «Martín G.»), o casi iguales (una o dos letras). Solo se listan: unirlas lo decide Hermes.
 */
export const nombresParecidos = (lista: Array<{ id: number; nombre: string }> = prestatarios()): Array<[{ id: number; nombre: string }, { id: number; nombre: string }]> => {
	const llave = (n: string): string => normalizar(n).replace(/[^a-z0-9ñ ]/g, '').replace(/\s+/g, ' ').trim();
	const pares: Array<[{ id: number; nombre: string }, { id: number; nombre: string }]> = [];
	const llaves = lista.map((x) => llave(x.nombre));
	for (let i = 0; i < lista.length; i++) {
		for (let j = i + 1; j < lista.length; j++) {
			const a = llaves[i];
			const b = llaves[j];
			if (!a || !b) continue;
			const prefijo = a.length !== b.length && (b.startsWith(`${a} `) || a.startsWith(`${b} `));
			const tope = Math.min(a.length, b.length) >= 8 ? 2 : 1;
			if (a === b || prefijo || distancia(a, b) <= tope) pares.push([lista[i], lista[j]]);
		}
	}
	return pares;
};
