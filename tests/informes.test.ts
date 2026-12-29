/**
 * El scraper de informes con las páginas del IIEP guardadas (tests/fixtures/iiep, bajadas el 28/12/2026) y PDF falsos.
 * Nada sale a internet.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { abrirBase, db, usarBase } from '../src/lib/db.ts';
import { guardarCache, leerCache } from '../src/lib/cache.ts';
import { obra, obras } from '../src/lib/contenido.ts';
import { ErrorEstructura, LISTADO, mesDelNumero, parsearInforme, parsearListado, prepararNuevos, publicar, ultimoPublicado, type Dependencias, esDelIiep } from '../src/lib/informes.ts';

const fixture = (n: string) => readFileSync(new URL(`./fixtures/iiep/${n}.html`, import.meta.url), 'utf8');
const PAGINAS: Record<string, string> = {
	[LISTADO]: fixture('listado'),
	'https://economicas.uba.ar/iiep/el-panorama-financiero-bajo-presion/': fixture('post-20'),
	'https://economicas.uba.ar/iiep/la-desinflacion-se-ralentizo-en-un-contexto-global-turbulento/': fixture('post-19'),
	'https://economicas.uba.ar/iiep/una-economia-nuevamente-en-recesion-sin-shock-externo-ni-devaluacion/': fixture('post-18'),
	'https://economicas.uba.ar/iiep/una-radiografia-de-las-reservas-netas/': fixture('post-17'),
	'https://economicas.uba.ar/iiep/propuesta-de-reformas-del-bcra-y-la-regla-fiscal/': fixture('post-16'),
};

/** Un PDF falso: lleva su número, y pdftotext «devuelve» la portada que corresponda. */
const dependencias = (textos: Record<number, string> = {}, paginas = PAGINAS): Dependencias => ({
	obtener: async (url) => { if (!(url in paginas)) throw new Error(`sin fixture para ${url}`); return paginas[url]; },
	bajar: async (url) => Buffer.from(`%PDF-1.4 falso ${url.match(/N-?(\d+)\.pdf/i)?.[1]}`),
	textoDelPdf: (pdf) => {
		const n = Number(pdf.toString().split(' ').pop());
		return textos[n] ?? `Informe de coyuntura macroeconómica N° ${n}\nElaboración: Joaquín Waldman\nColaboración: Hermes Fernández, Martina Folgado`;
	},
});

beforeEach(() => {
	usarBase(abrirBase(':memory:'));
	const ins = db().prepare("INSERT INTO obras (slug, tipo, rol, titulo, serie, numero, fecha) VALUES (?, 'informe', 'colaborador', ?, 'Informe de coyuntura macroeconómica', ?, ?)");
	for (let n = 1; n <= 16; n++) ins.run(`informe-coyuntura-${n}`, `Informe ${n}`, n, mesDelNumero(n));
});

describe('leer las páginas del IIEP', () => {
	it('el listado trae los 20 informes, el más nuevo primero', () => {
		const lista = parsearListado(PAGINAS[LISTADO]);
		expect(lista).toHaveLength(20);
		expect(lista[0]).toEqual({ url: 'https://economicas.uba.ar/iiep/el-panorama-financiero-bajo-presion/', titulo: 'El panorama financiero bajo presión' });
		expect(lista.at(-1)?.titulo).toBe('Nuevo esquema de flotación entre bandas cambiarias');
	});

	it('cada página da su número (el PDF más alto: los otros son referencias), su título y su mes', () => {
		const n20 = parsearInforme(fixture('post-20'), 'x');
		expect(n20).toMatchObject({ numero: 20, titulo: 'El panorama financiero bajo presión', fecha: '2026-12' });
		expect(n20.pdfUrl).toBe('https://economicas.uba.ar/iiep/wp-content/uploads/Informe-macroeconomico-N-20.pdf');
		// El 18 tiene otro nombre de archivo, sin guiones.
		expect(parsearInforme(fixture('post-18'), 'x')).toMatchObject({ numero: 18, fecha: '2026-10', pdfUrl: 'https://economicas.uba.ar/iiep/wp-content/uploads/InformeMacroeconomicoN18.pdf' });
		expect(parsearInforme(fixture('post-16'), 'x')).toMatchObject({ numero: 16, fecha: '2026-08', titulo: 'Propuesta de reformas del BCRA y la regla fiscal' });
	});

	it('el mes sale del número: el N° 1 es mayo de 2025', () => {
		expect([1, 8, 9, 16, 20].map(mesDelNumero)).toEqual(['2025-05', '2025-12', '2026-01', '2026-08', '2026-12']);
	});
});

describe('publicar los nuevos', () => {
	it('publica del 17 al 20 con la misma estructura, y la segunda vez no hace nada', async () => {
		guardarCache('/escritos', '<html>vieja</html>', 'text/html');
		const preparados = await prepararNuevos(dependencias());
		expect(preparados.map((p) => p.numero)).toEqual([17, 18, 19, 20]);
		expect(await publicar(preparados)).toEqual({ publicados: [17, 18, 19, 20], omitidos: [] });
		expect(obra('informe-coyuntura-18')).toMatchObject({ tipo: 'informe', numero: 18, fecha: '2026-10', serie: 'Informe de coyuntura macroeconómica', lugar: 'IIEP-Macro · FCE-UBA', nombre_archivo: 'Informe macroeconómico N 18.pdf', extension: 'pdf' });
		expect((db().prepare("SELECT rol FROM obras WHERE numero = 20").get() as { rol: string }).rol).toBe('colaborador');
		expect(leerCache('/escritos')).toBeUndefined();
		expect(await prepararNuevos(dependencias())).toEqual([]);
		expect(obras(['informe'])).toHaveLength(20);
	});

	it('si la página cambió y no la entiende, falla sin publicar nada', async () => {
		const rota = { ...PAGINAS, [LISTADO]: '<html><body><h1>Sitio en mantenimiento</h1></body></html>' };
		await expect(prepararNuevos(dependencias({}, rota))).rejects.toBeInstanceOf(ErrorEstructura);
		const sinPdf = { ...PAGINAS, 'https://economicas.uba.ar/iiep/una-radiografia-de-las-reservas-netas/': '<html><meta property="og:title" content="Una radiografía - IIEP"></html>' };
		await expect(prepararNuevos(dependencias({}, sinPdf))).rejects.toThrow(/no tiene el PDF/);
		expect(ultimoPublicado()).toBe(16);
	});

	it('si un PDF no dice su número, no publica ninguno (tampoco los que estaban bien)', async () => {
		await expect(prepararNuevos(dependencias({ 19: 'Otro documento cualquiera' }))).rejects.toThrow(/N° 19/);
		expect(ultimoPublicado()).toBe(16);
	});

	it('si lo que baja no es un PDF, falla', async () => {
		const dep = dependencias();
		dep.bajar = async () => Buffer.from('<!doctype html><title>404</title>');
		await expect(prepararNuevos(dep)).rejects.toThrow(/no es un PDF/);
	});

	it('si faltan números en el medio, falla en lugar de publicar con huecos', async () => {
		db().prepare('DELETE FROM obras WHERE numero > 14').run();
		// Con el último en el 14, el listado llega hasta el 16 y la página del 15 no está entre las guardadas.
		await expect(prepararNuevos(dependencias())).rejects.toThrow();
		expect(ultimoPublicado()).toBe(14);
	});

	it('un informe sin Hermes como colaborador no se publica, pero la numeración sigue', async () => {
		const preparados = await prepararNuevos(dependencias({ 19: 'Informe de coyuntura macroeconómica N° 19\nColaboración: Otra Persona' }));
		expect(await publicar(preparados)).toEqual({ publicados: [17, 18, 20], omitidos: [19] });
		expect(obra('informe-coyuntura-19')).toBeNull();
		expect(ultimoPublicado()).toBe(20);
		expect(await prepararNuevos(dependencias())).toEqual([]);
	});
});

describe('las direcciones que el scraper acepta', () => {
	it('solo https, el host y el puerto de siempre, sin usuario, en /iiep/', () => {
		expect(esDelIiep('https://economicas.uba.ar/iiep/informe')).toBe(true);
		expect(esDelIiep('https://www.economicas.uba.ar/iiep/informe')).toBe(true);
		for (const mala of ['https://economicas.uba.ar:8443/iiep/x', 'http://economicas.uba.ar/iiep/x', 'https://economicas.uba.ar@otro.ejemplo/iiep/x',
			'https://u:p@economicas.uba.ar/iiep/x', 'https://economicas.uba.ar.otro.ejemplo/iiep/x', 'https://economicas.uba.ar/otra/x', 'https://127.0.0.1/iiep/x']) {
			expect(esDelIiep(mala), mala).toBe(false);
		}
	});
});
