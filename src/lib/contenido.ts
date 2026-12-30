/** Lo que leen las páginas públicas. Nada de acá expone datos privados (a quién se prestó un libro, las personas). */

import { db } from './db.ts';
import { leerArchivo, type Archivo } from './media.ts';
import { normalizar } from './texto.ts';
import { NOMBRES_GENEROS } from './generos.ts';

export type Contacto = { correo: string; linkedin: string; github: string };

export const ajuste = (clave: string): string | null =>
	(db().prepare('SELECT valor FROM ajustes WHERE clave = ?').get(clave) as { valor: string } | undefined)?.valor ?? null;

export const contacto = (): Contacto => JSON.parse(ajuste('contacto') || '{"correo":"","linkedin":"","github":""}');

export const foto = (): Archivo | null => {
	const id = Number(ajuste('foto'));
	return id ? leerArchivo(db(), id) : null;
};

export type Pagina = { slug: string; titulo: string; cuerpo_md: string; actualizado_en: string };

export const pagina = (slug: string): Pagina | null =>
	(db().prepare('SELECT slug, titulo, cuerpo_md, actualizado_en FROM paginas WHERE slug = ?').get(slug) as Pagina | undefined) ?? null;

// --- Obras ------------------------------------------------------------------------------------------------------

export type Obra = {
	id: number;
	slug: string;
	tipo: 'escrito' | 'informe' | 'presentacion';
	titulo: string;
	serie: string;
	numero: number | null;
	fecha: string;
	lugar: string;
	resumen_md: string;
	minutos_lectura: number | null;
	/** «autor» o «colaborador» (los informes del IIEP son colaboraciones). */
	rol: 'autor' | 'colaborador';
	extension: string | null;
	sha256: string | null;
	nombre_archivo: string | null;
	bytes: number | null;
};

const SELECT_OBRA = `SELECT o.id, o.slug, o.tipo, o.titulo, o.serie, o.numero, o.fecha, o.lugar, o.resumen_md, o.minutos_lectura, o.rol,
	a.extension, a.sha256, a.nombre AS nombre_archivo, a.bytes
	FROM obras o LEFT JOIN archivos a ON a.id = o.archivo_id`;

/** Las obras publicadas, de la más nueva a la más vieja. */
export const obras = (tipos?: Obra['tipo'][]): Obra[] => {
	const filtro = tipos?.length ? `AND o.tipo IN (${tipos.map(() => '?').join(',')})` : '';
	return db().prepare(`${SELECT_OBRA} WHERE o.publicada = 1 ${filtro} ORDER BY o.fecha DESC, o.numero DESC, o.id DESC`).all(...(tipos || [])) as Obra[];
};

export const obra = (slug: string): Obra | null =>
	(db().prepare(`${SELECT_OBRA} WHERE o.publicada = 1 AND o.slug = ?`).get(slug) as Obra | undefined) ?? null;

/** La dirección pública del archivo de una obra. */
export const urlObra = (o: Pick<Obra, 'tipo' | 'slug' | 'extension'>): string | null =>
	o.extension ? `/${o.tipo === 'presentacion' ? 'presentaciones' : 'escritos'}/${o.slug}.${o.extension}` : null;

// --- CV ---------------------------------------------------------------------------------------------------------

export type EntradaCv = { id: number; titulo: string; lugar: string; periodo: string; detalle_md: string };
export type SeccionCv = { id: number; titulo: string; entradas: EntradaCv[] };

export const cv = (): SeccionCv[] => {
	const secciones = db().prepare('SELECT id, titulo FROM cv_secciones ORDER BY orden').all() as Array<{ id: number; titulo: string }>;
	const entradas = db().prepare('SELECT id, seccion_id, titulo, lugar, periodo, detalle_md FROM cv_entradas ORDER BY orden').all() as Array<EntradaCv & { seccion_id: number }>;
	return secciones.map((s) => ({ ...s, entradas: entradas.filter((e) => e.seccion_id === s.id) }));
};

// --- Biblioteca -------------------------------------------------------------------------------------------------

export type Libro = { id: number; titulo: string; autor: string; editorial: string; anio: number | null; pais: string; genero: string | null; subgenero: string | null; subgenero2: string | null; prestado: boolean };

export const DECADAS = ['Sin año', 'Hasta 1950', '1960', '1970', '1980', '1990', '2000', '2010', '2020'] as const;
export const PAISES_COLOR = ['Argentina', 'España', 'México', 'Uruguay', 'Chile'] as const;

export const decadaDe = (anio: number | null): number => {
	if (!anio) return 0;
	if (anio < 1960) return 1;
	return Math.min(8, Math.floor((anio - 1960) / 10) + 2);
};

export const ORDENES = ['autor', 'titulo', 'editorial', 'anio', 'pais', 'estado'] as const;
export type Orden = (typeof ORDENES)[number];
export type Filtros = { q?: string; pais?: string; genero?: string; decada?: number; estado?: 'casa' | 'prestado'; orden?: Orden; dir?: 'asc' | 'desc' };

/** Todos los libros visibles (sin los borrados), con si están prestados. */
export const libros = (): Libro[] =>
	(db().prepare(`SELECT l.id, l.titulo, l.autor, l.editorial, l.anio, l.pais, l.genero, l.subgenero, l.subgenero2,
		EXISTS (SELECT 1 FROM prestamos p WHERE p.libro_id = l.id AND p.hasta IS NULL) AS prestado
		FROM libros l WHERE l.borrado_en IS NULL`).all() as Array<Omit<Libro, 'prestado'> & { prestado: number }>)
		.map((l) => ({ ...l, prestado: l.prestado === 1 }));

export const filtrarLibros = (todos: Libro[], f: Filtros): Libro[] => {
	const q = normalizar(f.q?.trim() || '');
	const palabras = q.split(/\s+/).filter(Boolean);
	const lista = todos.filter((l) => {
		if (f.pais && l.pais !== f.pais) return false;
		if (f.genero && l.genero !== f.genero) return false;
		if (f.decada !== undefined && decadaDe(l.anio) !== f.decada) return false;
		if (f.estado && (f.estado === 'prestado') !== l.prestado) return false;
		if (!palabras.length) return true;
		const texto = normalizar(`${l.titulo} ${l.autor} ${l.editorial}`);
		return palabras.every((p) => texto.includes(p));
	});
	const orden = f.orden || 'autor';
	const signo = f.dir === 'desc' ? -1 : 1;
	// Lo vacío (sin año, sin editorial) va siempre al final, en los dos sentidos.
	const clave = (l: Libro): string | null => {
		if (orden === 'anio') return l.anio ? String(l.anio) : null;
		if (orden === 'estado') return l.prestado ? 'prestado' : 'casa';
		const v = normalizar(l[orden] || '');
		return v || null;
	};
	return lista.sort((a, b) => {
		const ka = clave(a);
		const kb = clave(b);
		if (ka === null || kb === null) return ka === kb ? a.id - b.id : ka === null ? 1 : -1;
		return signo * ka.localeCompare(kb, 'es') || normalizar(a.autor).localeCompare(normalizar(b.autor), 'es') || a.id - b.id;
	});
};

export const libro = (id: number): Libro | null => libros().find((l) => l.id === id) ?? null;

/** Los géneros que tiene la biblioteca, de la lista cerrada y en su orden (src/lib/generos.ts). */
export const generos = (todos: Libro[]): string[] => NOMBRES_GENEROS.filter((g) => todos.some((l) => l.genero === g));

export const paises = (todos: Libro[]): string[] => {
	const cuenta = new Map<string, number>();
	for (const l of todos) if (l.pais) cuenta.set(l.pais, (cuenta.get(l.pais) || 0) + 1);
	return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
};

/** El libro que Hermes marcó como «leyendo ahora», si hay. */
export const leyendo = (): Libro | null => {
	const id = Number(ajuste('leyendo'));
	return id ? libro(id) : null;
};
