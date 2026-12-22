/**
 * La importación del Excel de la biblioteca (o de su CSV): primero se compara y se muestra qué cambia; después, con la
 * confirmación, se aplica. Los libros se reconocen por título y autor (sin tildes ni mayúsculas).
 *
 * - Nuevos: están en la planilla y no en la base. Se agregan.
 * - Cambiados: la editorial, el año, el país o el «prestado» no coinciden. Se actualizan.
 * - Faltan: están en la base y no en la planilla. No se tocan, salvo que se pida borrarlos (se pueden restaurar).
 *
 * El «prestado» de la planilla es Sí o No; el panel sabe más (a quién y desde cuándo). Si la planilla dice Sí y el libro
 * no está prestado, se abre un préstamo sin anotar; si dice No y está prestado, se anota que volvió hoy.
 */

import { db, escribirContenido } from './db.ts';
import { hoy } from './biblioteca.ts';
import { normalizar } from './texto.ts';

export type FilaPlanilla = { titulo: string; autor: string; editorial: string; anio: number | null; pais: string; prestado: boolean };

export type Cambio = { id: number; antes: FilaPlanilla; despues: FilaPlanilla; campos: string[] };

export type Plan = {
	nuevos: FilaPlanilla[];
	cambiados: Cambio[];
	faltan: Array<{ id: number; titulo: string; autor: string }>;
	iguales: number;
	errores: string[];
};

const COLUMNAS: Record<keyof FilaPlanilla, string[]> = {
	titulo: ['titulo', 'título', 'title'],
	autor: ['autor', 'autores', 'author'],
	editorial: ['editorial'],
	anio: ['anio', 'año', 'ano', 'year'],
	pais: ['pais', 'país'],
	prestado: ['prestado', 'prestamo', 'préstamo'],
};

const clave = (titulo: string, autor: string): string => `${normalizar(titulo).replace(/\W+/g, ' ').trim()}|${normalizar(autor).replace(/\W+/g, ' ').trim()}`;

/** Pasa las filas crudas (con cabecera) a libros. Exige al menos la columna del título. */
export const interpretar = (filas: string[][]): { libros: FilaPlanilla[]; errores: string[] } => {
	const [cabecera, ...resto] = filas;
	if (!cabecera) return { libros: [], errores: ['La planilla está vacía.'] };
	const indice = Object.fromEntries(Object.entries(COLUMNAS).map(([k, nombres]) => [k, cabecera.findIndex((c) => nombres.includes(normalizar(c.trim())) || nombres.includes(c.trim().toLowerCase()))])) as Record<keyof FilaPlanilla, number>;
	if (indice.titulo < 0) return { libros: [], errores: ['No encontré la columna «Titulo» en la primera fila.'] };
	const errores: string[] = [];
	const libros: FilaPlanilla[] = [];
	const vistos = new Set<string>();
	resto.forEach((f, i) => {
		const celda = (k: keyof FilaPlanilla) => (indice[k] >= 0 ? (f[indice[k]] ?? '').replace(/\s+/g, ' ').trim() : '');
		const titulo = celda('titulo').slice(0, 300);
		if (!titulo) { errores.push(`Fila ${i + 2}: sin título, se saltea.`); return; }
		const anio = Number.parseInt(celda('anio'), 10);
		const libro: FilaPlanilla = {
			titulo, autor: celda('autor').slice(0, 300), editorial: celda('editorial').slice(0, 200),
			anio: Number.isFinite(anio) && anio > 1400 && anio < 2200 ? anio : null,
			pais: celda('pais').slice(0, 80), prestado: /^s[ií]/i.test(celda('prestado')),
		};
		const k = clave(libro.titulo, libro.autor);
		if (vistos.has(k)) { errores.push(`Fila ${i + 2}: «${titulo}» está repetido, se usa la primera vez.`); return; }
		vistos.add(k);
		libros.push(libro);
	});
	return { libros, errores };
};

export const comparar = (filas: string[][]): Plan => {
	const { libros, errores } = interpretar(filas);
	const actuales = db().prepare(`SELECT l.id, l.titulo, l.autor, l.editorial, l.anio, l.pais,
		EXISTS (SELECT 1 FROM prestamos p WHERE p.libro_id = l.id AND p.hasta IS NULL) AS prestado
		FROM libros l WHERE l.borrado_en IS NULL`).all() as Array<Omit<FilaPlanilla, 'prestado'> & { id: number; prestado: number }>;
	const porClave = new Map(actuales.map((a) => [clave(a.titulo, a.autor), { ...a, prestado: a.prestado === 1 }]));
	const plan: Plan = { nuevos: [], cambiados: [], faltan: [], iguales: 0, errores };
	const encontrados = new Set<number>();
	for (const l of libros) {
		const a = porClave.get(clave(l.titulo, l.autor));
		if (!a) { plan.nuevos.push(l); continue; }
		encontrados.add(a.id);
		const campos = (['editorial', 'anio', 'pais', 'prestado'] as const).filter((c) => a[c] !== l[c]);
		if (campos.length) plan.cambiados.push({ id: a.id, antes: a, despues: l, campos });
		else plan.iguales++;
	}
	plan.faltan = actuales.filter((a) => !encontrados.has(a.id)).map(({ id, titulo, autor }) => ({ id, titulo, autor }));
	return plan;
};

export type Aplicado = { agregados: number; actualizados: number; borrados: number };

export const aplicar = (plan: Plan, usuarioId: number, borrarFaltantes: boolean): Aplicado =>
	escribirContenido((b) => {
		const insLibro = b.prepare('INSERT INTO libros (titulo, autor, editorial, anio, pais, creado_por) VALUES (?, ?, ?, ?, ?, ?)');
		const abrir = b.prepare("INSERT INTO prestamos (libro_id, a_quien, desde, nota, creado_por) VALUES (?, '', ?, 'Prestado según el Excel: falta anotar a quién', ?)");
		const cerrar = b.prepare("UPDATE prestamos SET hasta = ?, nota = TRIM(nota || ' Cerrado por la importación del Excel.') WHERE libro_id = ? AND hasta IS NULL");
		const actualizar = b.prepare('UPDATE libros SET editorial = ?, anio = ?, pais = ?, actualizado_en = ?, actualizado_por = ? WHERE id = ?');
		const instante = new Date().toISOString();
		for (const l of plan.nuevos) {
			const id = insLibro.run(l.titulo, l.autor, l.editorial, l.anio, l.pais, usuarioId).lastInsertRowid;
			if (l.prestado) abrir.run(id, hoy(), usuarioId);
		}
		for (const c of plan.cambiados) {
			actualizar.run(c.despues.editorial, c.despues.anio, c.despues.pais, instante, usuarioId, c.id);
			if (c.campos.includes('prestado')) {
				if (c.despues.prestado) abrir.run(c.id, hoy(), usuarioId);
				else cerrar.run(hoy(), c.id);
			}
		}
		let borrados = 0;
		if (borrarFaltantes) {
			const borrar = b.prepare('UPDATE libros SET borrado_en = ?, actualizado_por = ? WHERE id = ? AND borrado_en IS NULL');
			for (const f of plan.faltan) borrados += borrar.run(instante, usuarioId, f.id).changes;
		}
		return { agregados: plan.nuevos.length, actualizados: plan.cambiados.length, borrados };
	});
