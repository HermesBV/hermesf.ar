/**
 * La biblioteca del panel (libros, géneros, préstamos y personas) y la edición del contenido, sin HTTP. También: que
 * guardar vacíe la caché de páginas y que el Markdown y las subidas no dejen pasar nada peligroso.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { abrirBase, db, usarBase, versionContenido } from '../src/lib/db.ts';
import { guardarCache, leerCache } from '../src/lib/cache.ts';
import { buscarLibros, borrarLibro, crearLibro, devolver, editarLibro, editarPrestamo, editarPrestatario, historialDe, libroPanel, nombresParecidos, nombresPrestatarios, prestar, prestatarios, restaurarLibro, unirPrestatarios, validarLibro } from '../src/lib/biblioteca.ts';
import { GENEROS, validarClasificacion } from '../src/lib/generos.ts';
import { migraciones } from '../src/lib/esquema.ts';
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { crearEntrada, crearSeccion, crearObra, editarObra, guardarAjustes, guardarPagina, mover, obraPanel, restaurarVersion, validarObra, versiones } from '../src/lib/edicion.ts';
import { contacto, cv, filtrarLibros, libros, obra, obras, pagina } from '../src/lib/contenido.ts';
import { markdown } from '../src/lib/markdown.ts';
import { fechaCorta } from '../src/lib/texto.ts';
import { reconocerTipo } from '../src/lib/media.ts';

const formulario = (datos: Record<string, string>) => ({ get: (k: string) => (k in datos ? datos[k] : null) });
const HERMES = 1;

beforeEach(() => {
	usarBase(abrirBase(':memory:'));
	db().prepare("INSERT INTO usuarios (id, usuario, nombre, rol, id_webauthn) VALUES (1, 'hermes', 'Hermes', 'admin', x'01')").run();
});

describe('la biblioteca desde el panel', () => {
	it('carga, edita, borra y restaura, y la búsqueda no distingue tildes', () => {
		const d = validarLibro(formulario({ titulo: '  Rayuela ', autor: 'Cortázar, J.', editorial: 'Sudamericana', anio: '1963', pais: 'Argentina' }));
		if (!d.ok) throw new Error(d.error);
		expect(d.valor.titulo).toBe('Rayuela');
		const id = crearLibro(d.valor, HERMES, 'Lucía');
		expect(libroPanel(id)?.prestamo?.a_quien).toBe('Lucía');
		expect(buscarLibros('cortazar').map((l) => l.id)).toEqual([id]);
		expect(buscarLibros('rayu').map((l) => l.id)).toEqual([id]);
		expect(editarLibro(id, { ...d.valor, anio: 1964 }, HERMES)).toBe(true);
		expect(borrarLibro(id, HERMES)).toBe(true);
		expect(libros()).toHaveLength(0);
		expect(buscarLibros('', { borrados: true })).toHaveLength(1);
		expect(editarLibro(id, d.valor, HERMES)).toBe(false);
		expect(restaurarLibro(id, HERMES)).toBe(true);
		expect(libros()[0].anio).toBe(1964);
	});

	it('valida el año y el título', () => {
		expect(validarLibro(formulario({ titulo: '' })).ok).toBe(false);
		expect(validarLibro(formulario({ titulo: 'X', anio: '19' })).ok).toBe(false);
		expect(validarLibro(formulario({ titulo: 'X', anio: '' })).ok).toBe(true);
	});

	it('presta, no deja prestar dos veces y anota la vuelta; editar sin nota la conserva', () => {
		const id = crearLibro({ titulo: 'El Aleph', autor: 'Borges, J. L.', editorial: '', anio: null, pais: '', notas: '' }, HERMES);
		const p = prestar(id, 'Martín', '2026-11-02', 'lo pidió para la facu', HERMES);
		if (!p.ok) throw new Error(p.error);
		expect(prestar(id, 'Otra persona', null, '', HERMES).ok).toBe(false);
		expect(editarPrestamo(p.valor, 'Martín G.', '2026-11-03', null)).toBe(true);
		expect(libroPanel(id)?.prestamo).toMatchObject({ a_quien: 'Martín G.', nota: 'lo pidió para la facu' });
		// «Martín» quedó sin préstamos al corregir el nombre: se saca.
		expect(nombresPrestatarios()).toEqual(['Martín G.']);
		expect(editarPrestamo(p.valor, '   ', null, null)).toBe(false);
		expect(libros()[0].prestado).toBe(true);
		expect(devolver(p.valor)).toBe(true);
		expect(devolver(p.valor)).toBe(false);
		expect(libros()[0].prestado).toBe(false);
	});

	it('guardar sube la versión del contenido y vacía la caché de páginas', () => {
		guardarCache('/vbiblioteca', '<html>vieja</html>', 'text/html');
		const antes = versionContenido();
		crearLibro({ titulo: 'Nuevo', autor: '', editorial: '', anio: null, pais: '', notas: '' }, HERMES);
		expect(versionContenido()).toBe(antes + 1);
		expect(leerCache('/vbiblioteca')).toBeUndefined();
	});
});

describe('las personas a las que se les presta', () => {
	const libroNuevo = (titulo: string): number => crearLibro({ titulo, autor: '', editorial: '', anio: null, pais: '', notas: '' }, HERMES);

	it('un nombre nuevo crea la persona; el mismo nombre (sin mayúsculas ni espacios de más) es la misma', () => {
		const a = libroNuevo('Uno');
		const b = libroNuevo('Dos');
		const p = prestar(a, 'Martín  García', '2026-10-01', '', HERMES);
		if (!p.ok) throw new Error(p.error);
		expect(prestar(b, ' martín garcía ', '2026-11-01', '', HERMES).ok).toBe(true);
		expect(prestatarios()).toHaveLength(1);
		expect(nombresPrestatarios()).toEqual(['Martín García']);
		expect(devolver(p.valor, '2026-10-20')).toBe(true);
		const historial = historialDe(prestatarios()[0].id);
		expect(historial.map((h) => [h.titulo, h.desde, h.hasta])).toEqual([['Dos', '2026-11-01', null], ['Uno', '2026-10-01', '2026-10-20']]);
		expect(prestatarios()[0]).toMatchObject({ prestados: 1, total: 2, ultimo: '2026-11-01' });
	});

	it('cambiar a quién en un préstamo abierto apunta a otra persona (o la crea); el historial de la primera no se pierde', () => {
		const a = libroNuevo('Uno');
		const p = prestar(a, 'Ana', null, '', HERMES);
		if (!p.ok) throw new Error(p.error);
		expect(editarPrestamo(p.valor, 'Ana Pérez', '2026-12-01', null, HERMES)).toBe(true);
		expect(libroPanel(a)?.prestamo?.a_quien).toBe('Ana Pérez');
		// «Ana» quedó sin préstamos (era un error de tipeo): se saca.
		expect(prestatarios().map((q) => q.nombre)).toEqual(['Ana Pérez']);
		// Las mayúsculas con tilde no hacen otra persona.
		const b = prestar(libroNuevo('Dos'), 'Álvaro', null, '', HERMES);
		if (!b.ok) throw new Error(b.error);
		expect(prestar(libroNuevo('Tres'), 'ÁLVARO', null, '', HERMES).ok).toBe(true);
		expect(prestatarios().map((q) => q.nombre)).toEqual(['Álvaro', 'Ana Pérez']);
	});

	it('lista los nombres parecidos sin unirlos, y unir pasa los préstamos a la elegida', () => {
		const ids = ['Martín', 'Martín G.', 'Martin', 'Lucía Fernández', 'Lucia Fernandes', 'Pedro'].map((n, i) => {
			const r = prestar(libroNuevo(`Libro ${i}`), n, null, '', HERMES);
			if (!r.ok) throw new Error(r.error);
			return (db().prepare('SELECT prestatario_id AS id FROM prestamos WHERE id = ?').get(r.valor) as { id: number }).id;
		});
		const pares = nombresParecidos().map(([a, b]) => [a.nombre, b.nombre].sort().join(' / ')).sort();
		expect(pares).toEqual(['Lucia Fernandes / Lucía Fernández', 'Martin / Martín', 'Martin / Martín G.', 'Martín / Martín G.']);
		expect(prestatarios()).toHaveLength(6);
		expect(unirPrestatarios(ids[1], ids[0])).toBe(true);
		expect(prestatarios()).toHaveLength(5);
		expect(historialDe(ids[0])).toHaveLength(2);
		expect(unirPrestatarios(ids[0], ids[0])).toBe(false);
		// Renombrar a un nombre que ya es de otra no se hace solo: eso es unirlas.
		expect(editarPrestatario(ids[2], 'martín', '').ok).toBe(false);
		expect(editarPrestatario(ids[2], 'Martín López', 'compañero de la facu').ok).toBe(true);
	});

	it('la migración pasa los nombres anotados a personas, sin unir los que solo se parecen', () => {
		const b = new Database(':memory:');
		b.transaction(() => { for (const m of migraciones.slice(0, 6)) b.exec(m); })();
		b.exec(`INSERT INTO libros (id, titulo) VALUES (1, 'A'), (2, 'B'), (3, 'C'), (4, 'D');
			INSERT INTO prestamos (libro_id, a_quien, desde, hasta) VALUES (1, 'Juan', '2026-01-01', '2026-02-01'), (2, ' juan ', '2026-03-01', NULL),
				(3, 'Juan P.', '2026-03-02', NULL), (4, '', NULL, NULL);`);
		b.exec(migraciones[6]);
		expect(b.prepare('SELECT nombre FROM prestatarios ORDER BY id').all()).toEqual([{ nombre: 'Juan' }, { nombre: 'Juan P.' }]);
		expect(b.prepare('SELECT libro_id, prestatario_id FROM prestamos ORDER BY libro_id').all()).toEqual([
			{ libro_id: 1, prestatario_id: 1 }, { libro_id: 2, prestatario_id: 1 }, { libro_id: 3, prestatario_id: 2 }, { libro_id: 4, prestatario_id: null },
		]);
	});

	it('las fechas de los préstamos se muestran tal cual, sin correrlas de huso', () => {
		expect(fechaCorta('2026-12-20')).toBe('20 dic 2026');
		expect(fechaCorta('2026-12-20T02:00:00.000Z')).toBe('19 dic 2026');
	});

	it('ningún código borra préstamos ni personas (no hay plazo de retención)', () => {
		for (const ruta of ['src/lib/biblioteca.ts', 'src/lib/acceso/registro.ts', 'scripts/vigilar.ts', 'scripts/respaldo.ts']) {
			const codigo = readFileSync(ruta, 'utf8');
			expect(codigo).not.toMatch(/DELETE FROM prestamos/i);
			// En biblioteca.ts, solo al unir dos personas y al sacar una que quedó sin ningún préstamo.
			expect(codigo.match(/DELETE FROM prestatarios/gi)?.length ?? 0).toBeLessThanOrEqual(ruta === 'src/lib/biblioteca.ts' ? 2 : 0);
		}
	});
});

describe('el género de los libros', () => {
	it('solo acepta géneros y subgéneros de la lista, cada subgénero de su género', () => {
		expect(validarClasificacion('Literatura', 'Novela', 'Ciencia ficción')).toEqual({ ok: true, valor: { genero: 'Literatura', subgenero: 'Novela', subgenero2: 'Ciencia ficción' } });
		expect(validarClasificacion('Literatura', 'Macroeconomía', '').ok).toBe(false);
		expect(validarClasificacion('Inventado', '', '').ok).toBe(false);
		expect(validarClasificacion('', 'Novela', '').ok).toBe(false);
		expect(validarClasificacion('Literatura', '', 'Novela')).toEqual({ ok: true, valor: { genero: 'Literatura', subgenero: 'Novela', subgenero2: null } });
		expect(validarClasificacion('', '', '')).toEqual({ ok: true, valor: { genero: null, subgenero: null, subgenero2: null } });
		expect(validarClasificacion('Literatura', 'Novela', 'Novela').ok && validarClasificacion('Literatura', 'Novela', 'Novela')).toMatchObject({ valor: { subgenero2: null } });
	});

	it('se guarda y se filtra en la vBiblioteca', () => {
		const d = validarLibro(formulario({ titulo: 'El capital', genero: 'Economía', subgenero: 'Economía política' }));
		if (!d.ok) throw new Error(d.error);
		const id = crearLibro(d.valor, HERMES);
		crearLibro({ titulo: 'Rayuela', autor: '', editorial: '', anio: null, pais: '', notas: '' }, HERMES);
		expect(libroPanel(id)).toMatchObject({ genero: 'Economía', subgenero: 'Economía política', subgenero2: null });
		expect(libros().find((l) => l.titulo === 'Rayuela')?.genero).toBeNull();
		expect(filtrarLibros(libros(), { genero: 'Economía' }).map((l) => l.titulo)).toEqual(['El capital']);
	});

	it('la lista del código y la de docs/biblioteca-generos.md son la misma', () => {
		const doc = readFileSync('docs/biblioteca-generos.md', 'utf8');
		const filas = [...doc.matchAll(/^\| ([^|]+) \| ([^|]+) \|$/gm)].filter(([, g]) => g !== 'Género' && !g.startsWith('---'));
		const delDoc = Object.fromEntries(filas.map(([, g, subs]) => [g.trim(), subs.split('·').map((x) => x.trim())]));
		expect(delDoc).toEqual(GENEROS);
	});
});

describe('la edición del contenido', () => {
	it('guarda los textos con versiones (solo si cambian) y vuelve a una anterior', () => {
		expect(guardarPagina('inicio', 'Hermes Fernández', 'Primera versión.', HERMES).ok).toBe(true);
		expect(guardarPagina('inicio', 'Hermes Fernández', 'Primera versión.', HERMES).ok).toBe(true);
		expect(guardarPagina('inicio', 'Hermes Fernández', 'Segunda versión.', HERMES).ok).toBe(true);
		const vs = versiones('inicio');
		expect(vs).toHaveLength(2);
		expect(restaurarVersion('inicio', vs[1].id, HERMES).ok).toBe(true);
		expect(pagina('inicio')?.cuerpo_md).toBe('Primera versión.');
		expect(versiones('inicio')).toHaveLength(3);
		expect(guardarPagina('inventada', 'x', 'y', HERMES).ok).toBe(false);
		expect(guardarPagina('inicio', '', 'y', HERMES).ok).toBe(false);
	});

	it('los ajustes rechazan links que no son https y correos raros', () => {
		expect(guardarAjustes(formulario({ correo: 'hermes@ejemplo.com', linkedin: 'javascript:alert(1)' })).ok).toBe(false);
		expect(guardarAjustes(formulario({ correo: 'no es un correo' })).ok).toBe(false);
		expect(guardarAjustes(formulario({ volanta: 'Sociología', correo: 'hermes@ejemplo.com', linkedin: 'https://www.linkedin.com/in/x/', github: '' })).ok).toBe(true);
		expect(contacto()).toEqual({ correo: 'hermes@ejemplo.com', linkedin: 'https://www.linkedin.com/in/x/', github: '' });
	});

	it('el CV se edita y se reordena', () => {
		const s = crearSeccion('Premios');
		if (!s.ok) throw new Error();
		const a = crearEntrada(s.valor, { titulo: 'Primero', lugar: '', periodo: '2024', detalle_md: '' });
		crearEntrada(s.valor, { titulo: 'Segundo', lugar: '', periodo: '2025', detalle_md: '' });
		expect(mover('cv_entradas', a, 'abajo')).toBe(true);
		expect(cv()[0].entradas.map((e) => e.titulo)).toEqual(['Segundo', 'Primero']);
		expect(mover('cv_entradas', a, 'abajo')).toBe(false);
	});

	it('las obras validan la fecha y su dirección no cambia al editarlas', async () => {
		expect(validarObra(formulario({ tipo: 'escrito', titulo: 'X', fecha: 'agosto' })).ok).toBe(false);
		expect(validarObra(formulario({ tipo: 'otro', titulo: 'X', fecha: '2026' })).ok).toBe(false);
		const d = validarObra(formulario({ tipo: 'informe', titulo: 'Informe nuevo', numero: '17', fecha: '2026-09', publicada: 'si' }));
		if (!d.ok) throw new Error(d.error);
		const id = await crearObra(d.valor, null);
		expect(obraPanel(id)?.slug).toBe('informe-coyuntura-17');
		expect(await editarObra(id, { ...d.valor, titulo: 'Otro título', publicada: false }, null)).toBe(true);
		expect(obraPanel(id)?.slug).toBe('informe-coyuntura-17');
		expect(obra('informe-coyuntura-17')).toBeNull();
	});
});

describe('el orden de la vBiblioteca', () => {
	it('ordena por cualquier columna, en los dos sentidos, con lo vacío siempre al final', () => {
		const datos = [
			{ titulo: 'B', autor: 'Zeta, A.', editorial: 'Sur', anio: 1990, pais: 'Argentina' },
			{ titulo: 'A', autor: 'Alfa, B.', editorial: '', anio: null, pais: 'México' },
			{ titulo: 'C', autor: 'Medio, C.', editorial: 'Emecé', anio: 2001, pais: 'España' },
		];
		for (const d of datos) crearLibro({ ...d, notas: '' }, HERMES);
		const todos = libros();
		const titulos = (o: Parameters<typeof filtrarLibros>[1]) => filtrarLibros(todos, o).map((l) => l.titulo).join('');
		expect(titulos({ orden: 'anio' })).toBe('BCA');
		expect(titulos({ orden: 'anio', dir: 'desc' })).toBe('CBA');
		expect(titulos({ orden: 'editorial' })).toBe('CBA');
		expect(titulos({ orden: 'editorial', dir: 'desc' })).toBe('BCA');
		expect(titulos({ orden: 'titulo', dir: 'desc' })).toBe('CBA');
		expect(titulos({ orden: 'pais' })).toBe('BCA');
	});
});

describe('los textos de Hermes', () => {
	it('la importación y la actualización usan la descripción y las palabras clave que dictó', async () => {
		const { DESCRIPCION, VOLANTA, CV_CHASKA } = await import('../src/lib/textos-hermes.ts');
		expect(DESCRIPCION).toBe("Consultoría de Ciberseguridad en Ch'aska y Coordinador de Datos del área Macro del IIEP (FCE-UBA)");
		expect(VOLANTA.endsWith('Datos · Ciberseguridad')).toBe(true);
		expect(CV_CHASKA).toMatchObject({ titulo: 'Consultoría en Ciberseguridad', lugar: "Ch'aska" });
	});

	it('el último escrito es siempre propio y las colaboraciones se marcan', () => {
		const ins = db().prepare("INSERT INTO obras (slug, tipo, rol, titulo, fecha) VALUES (?, ?, ?, ?, ?)");
		ins.run('propio-viejo', 'escrito', 'autor', 'Un escrito propio', '2025');
		ins.run('informe-coyuntura-20', 'informe', 'colaborador', 'Un informe', '2026-12');
		const escritos = obras(['escrito', 'informe']);
		expect(escritos[0].rol).toBe('colaborador');
		expect(escritos.find((o) => o.rol === 'autor')?.titulo).toBe('Un escrito propio');
	});
});

describe('lo que no tiene que pasar', () => {
	it('el Markdown no deja pasar scripts, eventos ni javascript:', () => {
		const html = markdown('<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)> <a href="https://ok.example" onclick="x()">ok</a>\n\n![foto](/media/abc-640.webp)');
		expect(html).not.toMatch(/<script|onerror|onclick|javascript:/i);
		expect(html).toContain('href="https://ok.example"');
		expect(html).toContain('rel="noopener noreferrer"');
		expect(html).toContain('src="/media/abc-640.webp"');
	});

	it('un archivo se reconoce por su contenido: SVG y HTML no pasan aunque digan .png', () => {
		expect(reconocerTipo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'))).toBeNull();
		expect(reconocerTipo(Buffer.from('<!doctype html><script>alert(1)</script>'))).toBeNull();
		expect(reconocerTipo(Buffer.from('%PDF-1.7 ...'))?.extension).toBe('pdf');
	});

	it('la búsqueda pública no rompe con caracteres raros', () => {
		crearLibro({ titulo: 'C++ para todos', autor: '', editorial: '', anio: null, pais: '', notas: '' }, HERMES);
		expect(buscarLibros('c++ "OR" *').length).toBeGreaterThanOrEqual(0);
		expect(filtrarLibros(libros(), { q: '"; DROP TABLE libros; --' })).toHaveLength(0);
	});
});
