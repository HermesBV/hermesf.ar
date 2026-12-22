/**
 * La biblioteca vista desde el panel: alta, edición, baja (con deshacer) y préstamos. Todo cambio pasa por
 * `escribirContenido`, así la página pública se actualiza en la próxima visita.
 */

import { ahora, db, escribirContenido } from './db.ts';
import { normalizar } from './texto.ts';
import type { Resultado } from './acceso/tipos.ts';

export type DatosLibro = { titulo: string; autor: string; editorial: string; anio: number | null; pais: string; notas: string };

export type Prestamo = { id: number; libro_id: number; a_quien: string; desde: string | null; hasta: string | null; nota: string };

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
	return { ok: true, valor: { titulo, autor: texto(f.get('autor'), LARGOS.autor), editorial: texto(f.get('editorial'), LARGOS.editorial), anio, pais: texto(f.get('pais'), LARGOS.pais), notas } };
};

export const validarFecha = (v: unknown): string | null => {
	const t = typeof v === 'string' ? v.trim() : '';
	return /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(t)) ? t : null;
};

export const hoy = (): string => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

// --- Lectura --------------------------------------------------------------------------------------------------

const prestamoAbierto = (id: number): Prestamo | null =>
	(db().prepare('SELECT id, libro_id, a_quien, desde, hasta, nota FROM prestamos WHERE libro_id = ? AND hasta IS NULL').get(id) as Prestamo | undefined) ?? null;

export const libroPanel = (id: number): LibroPanel | null => {
	const l = db().prepare('SELECT id, titulo, autor, editorial, anio, pais, notas, creado_en, actualizado_en, borrado_en FROM libros WHERE id = ?').get(id) as Omit<LibroPanel, 'prestamo'> | undefined;
	return l ? { ...l, prestamo: prestamoAbierto(id) } : null;
};

export const historialPrestamos = (id: number): Prestamo[] =>
	db().prepare('SELECT id, libro_id, a_quien, desde, hasta, nota FROM prestamos WHERE libro_id = ? ORDER BY COALESCE(desde, hasta) DESC, id DESC').all(id) as Prestamo[];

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
	db().prepare(`SELECT p.id, p.libro_id, p.a_quien, p.desde, p.hasta, p.nota, l.titulo, l.autor FROM prestamos p JOIN libros l ON l.id = p.libro_id
		WHERE p.hasta IS NULL AND l.borrado_en IS NULL ORDER BY p.a_quien = '' DESC, p.desde DESC, l.titulo`).all() as PrestamoListado[];

/** Los valores que ya existen, para sugerir al cargar (autores, editoriales, países). */
export const sugerencias = (columna: 'autor' | 'editorial' | 'pais', limite = 400): string[] =>
	(db().prepare(`SELECT ${columna} AS v, COUNT(*) AS n FROM libros WHERE borrado_en IS NULL AND ${columna} <> '' GROUP BY ${columna} ORDER BY n DESC LIMIT ?`).all(limite) as Array<{ v: string }>).map((f) => f.v);

export const ultimosCargados = (dias = 31): number =>
	(db().prepare('SELECT COUNT(*) AS n FROM libros WHERE borrado_en IS NULL AND creado_en > ?').get(new Date(Date.now() - dias * 86400 * 1000).toISOString()) as { n: number }).n;

// --- Escritura ------------------------------------------------------------------------------------------------

export const crearLibro = (d: DatosLibro, usuarioId: number, prestadoA = ''): number =>
	escribirContenido((b) => {
		const id = Number(b.prepare('INSERT INTO libros (titulo, autor, editorial, anio, pais, notas, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?)')
			.run(d.titulo, d.autor, d.editorial, d.anio, d.pais, d.notas, usuarioId).lastInsertRowid);
		if (prestadoA.trim()) b.prepare('INSERT INTO prestamos (libro_id, a_quien, desde, creado_por) VALUES (?, ?, ?, ?)').run(id, prestadoA.trim().slice(0, 120), hoy(), usuarioId);
		return id;
	});

export const editarLibro = (id: number, d: DatosLibro, usuarioId: number): boolean =>
	escribirContenido((b) => b.prepare(`UPDATE libros SET titulo = ?, autor = ?, editorial = ?, anio = ?, pais = ?, notas = ?, actualizado_en = ?, actualizado_por = ?
		WHERE id = ? AND borrado_en IS NULL`).run(d.titulo, d.autor, d.editorial, d.anio, d.pais, d.notas, ahora(), usuarioId, id).changes === 1);

/** Borrar es marcar: se puede deshacer desde la lista de borrados. */
export const borrarLibro = (id: number, usuarioId: number): boolean =>
	escribirContenido((b) => b.prepare('UPDATE libros SET borrado_en = ?, actualizado_por = ? WHERE id = ? AND borrado_en IS NULL').run(ahora(), usuarioId, id).changes === 1);

export const restaurarLibro = (id: number, usuarioId: number): boolean =>
	escribirContenido((b) => b.prepare('UPDATE libros SET borrado_en = NULL, actualizado_en = ?, actualizado_por = ? WHERE id = ? AND borrado_en IS NOT NULL').run(ahora(), usuarioId, id).changes === 1);

export const prestar = (libroId: number, aQuien: string, desde: string | null, nota: string, usuarioId: number): Resultado<number> => {
	const quien = aQuien.replace(/\s+/g, ' ').trim().slice(0, 120);
	if (!quien) return { ok: false, error: 'Escribí a quién se lo prestaste.' };
	const libro = libroPanel(libroId);
	if (!libro || libro.borrado_en) return { ok: false, error: 'Ese libro no está.' };
	if (libro.prestamo) return { ok: false, error: 'Ese libro ya está prestado: anotá primero que volvió.' };
	return { ok: true, valor: escribirContenido((b) => Number(b.prepare('INSERT INTO prestamos (libro_id, a_quien, desde, nota, creado_por) VALUES (?, ?, ?, ?, ?)')
		.run(libroId, quien, desde ?? hoy(), nota.trim().slice(0, 300), usuarioId).lastInsertRowid)) };
};

/** Edita un préstamo abierto. Sin `nota` (null), la deja como estaba. */
export const editarPrestamo = (prestamoId: number, aQuien: string, desde: string | null, nota: string | null): boolean => {
	const quien = aQuien.replace(/\s+/g, ' ').trim().slice(0, 120);
	if (!quien) return false;
	return escribirContenido((b) => b.prepare('UPDATE prestamos SET a_quien = ?, desde = ?, nota = COALESCE(?, nota) WHERE id = ? AND hasta IS NULL')
		.run(quien, desde, nota === null ? null : nota.trim().slice(0, 300), prestamoId).changes === 1);
};

export const devolver = (prestamoId: number, cuando: string | null = null): boolean =>
	escribirContenido((b) => b.prepare('UPDATE prestamos SET hasta = ? WHERE id = ? AND hasta IS NULL').run(cuando ?? hoy(), prestamoId).changes === 1);

export const marcarLeyendo = (libroId: number | null): void => {
	escribirContenido((b) => {
		if (libroId) b.prepare("INSERT INTO ajustes (clave, valor) VALUES ('leyendo', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor").run(String(libroId));
		else b.prepare("DELETE FROM ajustes WHERE clave = 'leyendo'").run();
	});
};
