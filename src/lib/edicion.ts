/**
 * La edición del contenido desde el panel (solo administradores): los textos en Markdown con sus versiones, los
 * ajustes (volanta, contacto, foto), el CV y las obras (escritos, informes y presentaciones). Todo pasa por
 * `escribirContenido`: lo guardado se ve en la próxima visita.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { db, escribirContenido, ahora } from './db.ts';
import { type Archivo, borrarDelDisco, rutaArchivo, soltarArchivo } from './media.ts';
import { slugDe } from './texto.ts';
import type { Resultado } from './acceso/tipos.ts';

const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const largo = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');

// --- Textos ---------------------------------------------------------------------------------------------------

/** Los textos del sitio que se editan, con lo que es cada uno. */
export const PAGINAS: Record<string, string> = {
	inicio: 'La presentación del inicio (el título es el nombre)',
	escritos: 'La bajada de Escritos',
	presentaciones: 'La bajada de Presentaciones',
	vbiblioteca: 'La bajada de la vBiblioteca (el título es el de la página)',
	cv: 'La introducción del CV (opcional)',
};

export const MAX_MARKDOWN = 50000;

export type PaginaEditable = { slug: string; titulo: string; cuerpo_md: string; actualizado_en: string; versiones: number };

export const paginasEditables = (): PaginaEditable[] =>
	db().prepare(`SELECT p.slug, p.titulo, p.cuerpo_md, p.actualizado_en, (SELECT COUNT(*) FROM paginas_versiones v WHERE v.slug = p.slug) AS versiones
		FROM paginas p ORDER BY p.slug`).all() as PaginaEditable[];

export const paginaEditable = (slug: string): PaginaEditable | null => paginasEditables().find((p) => p.slug === slug) ?? null;

/** Guarda un texto y deja la versión anterior en el historial (si cambió). */
export const guardarPagina = (slug: string, tituloCrudo: unknown, cuerpoCrudo: unknown, usuarioId: number): Resultado<void> => {
	if (!(slug in PAGINAS)) return { ok: false, error: 'Ese texto no existe.' };
	const titulo = texto(tituloCrudo, 200);
	if (!titulo) return { ok: false, error: 'El título no puede quedar vacío.' };
	if (typeof cuerpoCrudo === 'string' && cuerpoCrudo.length > MAX_MARKDOWN) return { ok: false, error: `El texto pasa de ${MAX_MARKDOWN} caracteres.` };
	const cuerpo = largo(cuerpoCrudo, MAX_MARKDOWN);
	escribirContenido((b) => {
		const antes = b.prepare('SELECT titulo, cuerpo_md FROM paginas WHERE slug = ?').get(slug) as { titulo: string; cuerpo_md: string } | undefined;
		if (antes && antes.titulo === titulo && antes.cuerpo_md === cuerpo) return;
		b.prepare(`INSERT INTO paginas (slug, titulo, cuerpo_md, actualizado_en, actualizado_por) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT(slug) DO UPDATE SET titulo = excluded.titulo, cuerpo_md = excluded.cuerpo_md, actualizado_en = excluded.actualizado_en, actualizado_por = excluded.actualizado_por`)
			.run(slug, titulo, cuerpo, ahora(), usuarioId);
		b.prepare('INSERT INTO paginas_versiones (slug, titulo, cuerpo_md, guardada_por) VALUES (?, ?, ?, ?)').run(slug, titulo, cuerpo, usuarioId);
	});
	return { ok: true, valor: undefined };
};

export type Version = { id: number; titulo: string; cuerpo_md: string; guardada_en: string; quien: string | null };

export const versiones = (slug: string, limite = 30): Version[] =>
	db().prepare(`SELECT v.id, v.titulo, v.cuerpo_md, v.guardada_en, u.nombre AS quien FROM paginas_versiones v LEFT JOIN usuarios u ON u.id = v.guardada_por
		WHERE v.slug = ? ORDER BY v.id DESC LIMIT ?`).all(slug, limite) as Version[];

export const restaurarVersion = (slug: string, versionId: number, usuarioId: number): Resultado<void> => {
	const v = db().prepare('SELECT titulo, cuerpo_md FROM paginas_versiones WHERE id = ? AND slug = ?').get(versionId, slug) as { titulo: string; cuerpo_md: string } | undefined;
	if (!v) return { ok: false, error: 'Esa versión no está.' };
	return guardarPagina(slug, v.titulo, v.cuerpo_md, usuarioId);
};

// --- Ajustes --------------------------------------------------------------------------------------------------

export type Ajustes = { volanta: string; ciudad: string; correo: string; linkedin: string; github: string };

export const guardarAjustes = (f: { get: (k: string) => unknown }): Resultado<Ajustes> => {
	const a: Ajustes = {
		volanta: texto(f.get('volanta'), 120), ciudad: texto(f.get('ciudad'), 80), correo: texto(f.get('correo'), 120),
		linkedin: texto(f.get('linkedin'), 200), github: texto(f.get('github'), 200),
	};
	if (a.correo && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(a.correo)) return { ok: false, error: 'El correo no parece válido.' };
	for (const [nombre, url] of [['LinkedIn', a.linkedin], ['GitHub', a.github]] as const) {
		if (url && !/^https:\/\/[^\s<>"]+$/.test(url)) return { ok: false, error: `El link de ${nombre} tiene que empezar con https://.` };
	}
	escribirContenido((b) => {
		const poner = b.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
		poner.run('volanta', a.volanta);
		poner.run('ciudad', a.ciudad);
		poner.run('contacto', JSON.stringify({ correo: a.correo, linkedin: a.linkedin, github: a.github }));
	});
	return { ok: true, valor: a };
};

export const cambiarFoto = (archivo: Archivo): Resultado<void> => {
	if (!archivo.tipo.startsWith('image/')) return { ok: false, error: 'La foto tiene que ser una imagen (JPG, PNG, WebP o AVIF).' };
	escribirContenido((b) => b.prepare("INSERT INTO ajustes (clave, valor) VALUES ('foto', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor").run(String(archivo.id)));
	return { ok: true, valor: undefined };
};

// --- CV -------------------------------------------------------------------------------------------------------

export type DatosEntrada = { titulo: string; lugar: string; periodo: string; detalle_md: string };

export const validarEntrada = (f: { get: (k: string) => unknown }): Resultado<DatosEntrada> => {
	const d = { titulo: texto(f.get('titulo'), 200), lugar: texto(f.get('lugar'), 200), periodo: texto(f.get('periodo'), 80), detalle_md: largo(f.get('detalle_md'), 2000) };
	if (!d.titulo && !d.detalle_md) return { ok: false, error: 'Escribí al menos un título o un detalle.' };
	return { ok: true, valor: d };
};

export const crearSeccion = (titulo: string): Resultado<number> => {
	const t = texto(titulo, 100);
	if (!t) return { ok: false, error: 'La sección necesita un título.' };
	return { ok: true, valor: escribirContenido((b) => Number(b.prepare('INSERT INTO cv_secciones (titulo, orden) VALUES (?, (SELECT COALESCE(MAX(orden), 0) + 1 FROM cv_secciones))').run(t).lastInsertRowid)) };
};

export const renombrarSeccion = (id: number, titulo: string): boolean => {
	const t = texto(titulo, 100);
	return !!t && escribirContenido((b) => b.prepare('UPDATE cv_secciones SET titulo = ? WHERE id = ?').run(t, id).changes === 1);
};

export const borrarSeccion = (id: number): boolean =>
	escribirContenido((b) => b.prepare('DELETE FROM cv_secciones WHERE id = ?').run(id).changes === 1);

export const crearEntrada = (seccionId: number, d: DatosEntrada): number =>
	escribirContenido((b) => Number(b.prepare(`INSERT INTO cv_entradas (seccion_id, titulo, lugar, periodo, detalle_md, orden)
		VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(orden), 0) + 1 FROM cv_entradas WHERE seccion_id = ?))`).run(seccionId, d.titulo, d.lugar, d.periodo, d.detalle_md, seccionId).lastInsertRowid));

export const editarEntrada = (id: number, d: DatosEntrada): boolean =>
	escribirContenido((b) => b.prepare('UPDATE cv_entradas SET titulo = ?, lugar = ?, periodo = ?, detalle_md = ? WHERE id = ?').run(d.titulo, d.lugar, d.periodo, d.detalle_md, id).changes === 1);

export const borrarEntrada = (id: number): boolean =>
	escribirContenido((b) => b.prepare('DELETE FROM cv_entradas WHERE id = ?').run(id).changes === 1);

/** Sube o baja una sección o una entrada un lugar, intercambiando el orden con la vecina. */
export const mover = (tabla: 'cv_secciones' | 'cv_entradas', id: number, direccion: 'arriba' | 'abajo'): boolean =>
	escribirContenido((b) => {
		const fila = b.prepare(`SELECT id, orden${tabla === 'cv_entradas' ? ', seccion_id' : ''} FROM ${tabla} WHERE id = ?`).get(id) as { id: number; orden: number; seccion_id?: number } | undefined;
		if (!fila) return false;
		const mismoGrupo = tabla === 'cv_entradas' ? 'AND seccion_id = ?' : '';
		const args: number[] = tabla === 'cv_entradas' ? [fila.orden, fila.seccion_id!] : [fila.orden];
		const vecina = b.prepare(`SELECT id, orden FROM ${tabla} WHERE orden ${direccion === 'arriba' ? '<' : '>'} ? ${mismoGrupo} ORDER BY orden ${direccion === 'arriba' ? 'DESC' : 'ASC'} LIMIT 1`).get(...args) as { id: number; orden: number } | undefined;
		if (!vecina) return false;
		b.prepare(`UPDATE ${tabla} SET orden = ? WHERE id = ?`).run(vecina.orden, fila.id);
		b.prepare(`UPDATE ${tabla} SET orden = ? WHERE id = ?`).run(fila.orden, vecina.id);
		return true;
	});

// --- Obras ----------------------------------------------------------------------------------------------------

export type TipoObra = 'escrito' | 'informe' | 'presentacion';
export const TIPOS_OBRA: Record<TipoObra, string> = { escrito: 'Ponencia o trabajo', informe: 'Informe de coyuntura', presentacion: 'Presentación' };

export type DatosObra = { tipo: TipoObra; titulo: string; serie: string; numero: number | null; fecha: string; lugar: string; resumen_md: string; publicada: boolean; rol: 'autor' | 'colaborador' };

export type ObraPanel = DatosObra & { id: number; slug: string; archivo_id: number | null; nombre_archivo: string | null; extension: string | null; bytes: number | null; minutos_lectura: number | null };

export const validarObra = (f: { get: (k: string) => unknown }): Resultado<DatosObra> => {
	const tipo = String(f.get('tipo')) as TipoObra;
	if (!(tipo in TIPOS_OBRA)) return { ok: false, error: 'Elegí qué tipo de obra es.' };
	const titulo = texto(f.get('titulo'), 300);
	if (!titulo) return { ok: false, error: 'El título no puede quedar vacío.' };
	const fecha = texto(f.get('fecha'), 7);
	if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(fecha)) return { ok: false, error: 'La fecha va como año (2026) o año y mes (2026-08).' };
	const numeroTexto = texto(f.get('numero'), 6);
	const numero = numeroTexto ? Number(numeroTexto) : null;
	if (numero !== null && (!Number.isInteger(numero) || numero < 1)) return { ok: false, error: 'El número tiene que ser un entero positivo.' };
	return { ok: true, valor: { tipo, titulo, serie: texto(f.get('serie'), 200), numero, fecha, lugar: texto(f.get('lugar'), 200), resumen_md: largo(f.get('resumen_md'), 3000), publicada: f.get('publicada') !== null && f.get('publicada') !== undefined && f.get('publicada') !== 'no', rol: f.get('colaboracion') === 'si' ? 'colaborador' : 'autor' } };
};

const SELECT_OBRA_PANEL = `SELECT o.id, o.slug, o.tipo, o.titulo, o.serie, o.numero, o.fecha, o.lugar, o.resumen_md, o.publicada, o.rol, o.archivo_id, o.minutos_lectura,
	a.nombre AS nombre_archivo, a.extension, a.bytes FROM obras o LEFT JOIN archivos a ON a.id = o.archivo_id`;

type FilaObra = Omit<ObraPanel, 'publicada'> & { publicada: number };
const deFila = (f: FilaObra): ObraPanel => ({ ...f, publicada: f.publicada === 1 });

export const obrasPanel = (): ObraPanel[] =>
	(db().prepare(`${SELECT_OBRA_PANEL} ORDER BY o.fecha DESC, o.numero DESC, o.id DESC`).all() as FilaObra[]).map(deFila);

export const obraPanel = (id: number): ObraPanel | null => {
	const f = db().prepare(`${SELECT_OBRA_PANEL} WHERE o.id = ?`).get(id) as FilaObra | undefined;
	return f ? deFila(f) : null;
};

const slugLibre = (base: string): string => {
	const existe = db().prepare('SELECT 1 FROM obras WHERE slug = ?');
	if (!existe.get(base)) return base;
	for (let n = 2; ; n++) if (!existe.get(`${base}-${n}`)) return `${base}-${n}`;
};

/** Los minutos de lectura de un PDF (pdftotext, a 220 palabras por minuto). Sin pdftotext, null. */
/** pdftotext corre aparte (sin trabar el sitio) y con un tiempo máximo: si no llega, no hay minutos de lectura. */
export const minutosDeLectura = async (a: Archivo): Promise<number | null> => {
	if (a.extension !== 'pdf') return null;
	try {
		const { stdout: t } = await promisify(execFile)('pdftotext', ['-q', rutaArchivo(a), '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 5000 });
		return Math.max(1, Math.round(t.split(/\s+/).filter((p) => /\p{L}/u.test(p)).length / 220));
	} catch {
		return null;
	}
};

export const crearObra = async (d: DatosObra, archivo: Archivo | null): Promise<number> => {
	// pdftotext puede tardar: se corre antes de abrir la transacción, no adentro.
	const minutos = archivo ? await minutosDeLectura(archivo) : null;
	return escribirContenido((b) => {
		const base = d.tipo === 'informe' && d.numero ? `informe-coyuntura-${d.numero}` : slugDe(d.titulo) || 'obra';
		return Number(b.prepare(`INSERT INTO obras (slug, tipo, titulo, serie, numero, fecha, lugar, resumen_md, archivo_id, minutos_lectura, publicada, rol)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(slugLibre(base), d.tipo, d.titulo, d.serie, d.numero, d.fecha, d.lugar, d.resumen_md,
			archivo?.id ?? null, minutos, d.publicada ? 1 : 0, d.rol).lastInsertRowid);
	});
};

/** Edita una obra. El slug (y por lo tanto su dirección pública) no cambia. Con `archivo`, lo reemplaza. */
export const editarObra = async (id: number, d: DatosObra, archivo: Archivo | null): Promise<boolean> => {
	const minutos = archivo ? await minutosDeLectura(archivo) : null;
	let aBorrar: string[] = [];
	const hecho = escribirContenido((b) => {
		const anterior = (b.prepare('SELECT archivo_id FROM obras WHERE id = ?').get(id) as { archivo_id: number | null } | undefined)?.archivo_id ?? null;
		const cambios = b.prepare(`UPDATE obras SET tipo = ?, titulo = ?, serie = ?, numero = ?, fecha = ?, lugar = ?, resumen_md = ?, publicada = ?, rol = ?, actualizada_en = ? WHERE id = ?`)
			.run(d.tipo, d.titulo, d.serie, d.numero, d.fecha, d.lugar, d.resumen_md, d.publicada ? 1 : 0, d.rol, ahora(), id).changes;
		if (cambios && archivo) {
			b.prepare('UPDATE obras SET archivo_id = ?, minutos_lectura = ? WHERE id = ?').run(archivo.id, minutos, id);
			if (anterior !== archivo.id) aBorrar = soltarArchivo(b, anterior);
		}
		return cambios === 1;
	});
	borrarDelDisco(aBorrar);
	return hecho;
};

/** Borra la obra y, si ninguna otra lo usa, su archivo: deja de estar en /media y en el disco. */
export const borrarObra = (id: number): boolean => {
	let aBorrar: string[] = [];
	const hecho = escribirContenido((b) => {
		const archivoId = (b.prepare('SELECT archivo_id FROM obras WHERE id = ?').get(id) as { archivo_id: number | null } | undefined)?.archivo_id ?? null;
		if (b.prepare('DELETE FROM obras WHERE id = ?').run(id).changes !== 1) return false;
		aBorrar = soltarArchivo(b, archivoId);
		return true;
	});
	borrarDelDisco(aBorrar);
	return hecho;
};

// --- Archivos sueltos (imágenes para los textos) ----------------------------------------------------------------

export type ArchivoListado = Archivo & { subido_en: string; usos: number };

export const archivosSubidos = (limite = 100): ArchivoListado[] =>
	(db().prepare(`SELECT a.id, a.sha256, a.nombre, a.tipo, a.bytes, a.extension, a.variantes, a.subido_en,
		(SELECT COUNT(*) FROM obras o WHERE o.archivo_id = a.id) + (SELECT COUNT(*) FROM ajustes j WHERE j.clave = 'foto' AND j.valor = CAST(a.id AS TEXT)) AS usos
		FROM archivos a ORDER BY a.id DESC LIMIT ?`).all(limite) as Array<ArchivoListado & { variantes: string }>)
		.map((a) => ({ ...a, variantes: JSON.parse(a.variantes as unknown as string) }));
