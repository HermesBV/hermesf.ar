/**
 * La biblioteca del panel, la importación del Excel y la edición del contenido, sin HTTP. También: que guardar vacíe la
 * caché de páginas y que el Markdown y las subidas no dejen pasar nada peligroso.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { abrirBase, db, usarBase, versionContenido } from '../src/lib/db.ts';
import { guardarCache, leerCache } from '../src/lib/cache.ts';
import { buscarLibros, borrarLibro, crearLibro, devolver, editarLibro, editarPrestamo, libroPanel, prestar, restaurarLibro, validarLibro } from '../src/lib/biblioteca.ts';
import { aplicar, comparar } from '../src/lib/importacion.ts';
import { leerCsv, leerPlanilla, leerXlsx } from '../src/lib/planillas.ts';
import { crearEntrada, crearSeccion, crearObra, editarObra, guardarAjustes, guardarPagina, mover, obraPanel, restaurarVersion, validarObra, versiones } from '../src/lib/edicion.ts';
import { contacto, cv, filtrarLibros, libros, obra, obras, pagina } from '../src/lib/contenido.ts';
import { markdown } from '../src/lib/markdown.ts';
import { reconocerTipo } from '../src/lib/media.ts';
import { armarXlsx } from './xlsx.ts';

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

describe('las planillas y la importación del Excel', () => {
	const CABECERA = ['Titulo', 'Autor', 'Editorial', 'Anio', 'Pais', 'Prestado'];

	it('lee un CSV con comillas, comas y punto y coma', () => {
		expect(leerCsv('Titulo,Autor\n"Uno, dos","Pichon-Riviere, E. ; Pampliega, A."\r\n"Con ""comillas""",X\n')).toEqual([
			['Titulo', 'Autor'], ['Uno, dos', 'Pichon-Riviere, E. ; Pampliega, A.'], ['Con "comillas"', 'X'],
		]);
	});

	it('lee un xlsx: textos compartidos, números y celdas vacías', () => {
		const xlsx = armarXlsx([CABECERA, ['La silla del águila', 'Fuentes, C.', 'Santillana', 2004, 'España', 'No'], ['Sin año & <raro>', '', '', '', '', 'Sí']]);
		expect(leerXlsx(xlsx)).toEqual([CABECERA, ['La silla del águila', 'Fuentes, C.', 'Santillana', '2004', 'España', 'No'], ['Sin año & <raro>', '', '', '', '', 'Sí']]);
		expect(leerPlanilla(xlsx)[1][0]).toBe('La silla del águila');
		expect(() => leerXlsx(Buffer.from('PK\u0003\u0004 esto no es un zip'))).toThrow();
	});

	it('compara antes de aplicar: nuevos, cambiados, faltan; y el prestado abre o cierra préstamos', () => {
		const a = crearLibro({ titulo: 'Rayuela', autor: 'Cortázar, J.', editorial: 'Sudamericana', anio: 1963, pais: 'Argentina', notas: '' }, HERMES);
		const b = crearLibro({ titulo: 'Ficciones', autor: 'Borges, J. L.', editorial: 'Emecé', anio: 1944, pais: 'Argentina', notas: '' }, HERMES, 'Sofía');
		const c = crearLibro({ titulo: 'Que no está', autor: 'Nadie', editorial: '', anio: null, pais: '', notas: '' }, HERMES);
		const plan = comparar([
			CABECERA,
			['RAYUELA', 'Cortazar, J.', 'Alfaguara', '1963', 'Argentina', 'Sí'],
			['Ficciones', 'Borges, J. L.', 'Emecé', '1944', 'Argentina', 'No'],
			['El túnel', 'Sabato, E.', 'Sur', '1948', 'Argentina', 'No'],
			['El túnel', 'Sabato, E.', 'Sur', '1948', 'Argentina', 'No'],
			['', 'Sin título', '', '', '', ''],
		]);
		expect(plan.nuevos.map((l) => l.titulo)).toEqual(['El túnel']);
		expect(plan.cambiados.map((x) => [x.id, x.campos])).toEqual([[a, ['editorial', 'prestado']], [b, ['prestado']]]);
		expect(plan.faltan.map((x) => x.id)).toEqual([c]);
		expect(plan.errores).toHaveLength(2);
		// Comparar no cambia nada.
		expect(libroPanel(a)?.editorial).toBe('Sudamericana');

		const r = aplicar(plan, HERMES, false);
		expect(r).toEqual({ agregados: 1, actualizados: 2, borrados: 0 });
		expect(libroPanel(a)).toMatchObject({ editorial: 'Alfaguara', prestamo: { a_quien: '' } });
		expect(libroPanel(b)?.prestamo).toBeNull();
		expect(libroPanel(c)?.borrado_en).toBeNull();
		expect(aplicar(comparar([CABECERA, ['Rayuela', 'Cortázar, J.', 'Alfaguara', '1963', 'Argentina', 'Sí']]), HERMES, true).borrados).toBe(3);
	});

	it('sin la columna del título, no importa nada', () => {
		const plan = comparar([['Nombre', 'Autor'], ['X', 'Y']]);
		expect(plan.nuevos).toHaveLength(0);
		expect(plan.errores[0]).toMatch(/Titulo/);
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
