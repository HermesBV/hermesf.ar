/**
 * Importa el contenido del sitio Quarto (legado/) a la base: la biblioteca, el CV, los escritos, los informes, las
 * presentaciones, la foto, los textos y las redirecciones de las direcciones viejas.
 *
 * Uso:  node scripts/importar-legado.ts [--reemplazar]
 *
 * Sin --reemplazar no toca una base que ya tiene libros. Con --reemplazar borra el contenido (nunca las personas, sus
 * llaves ni el registro de accesos) y lo vuelve a importar. Los archivos se guardan una sola vez por su sha256.
 *
 * Lo que no estaba en la página vieja y se suma acá (los informes 13 a 16 y la presentación de la UCA) lleva la fecha
 * deducida del PDF o del archivo: Hermes la confirma desde el panel.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { abrirBase, type Base } from '../src/lib/db.ts';
import { guardarArchivo } from '../src/lib/media.ts';
import { slugDe } from '../src/lib/texto.ts';

const legado = resolve('legado');
const reemplazar = process.argv.includes('--reemplazar');

// --- Utilidades -------------------------------------------------------------------------------------------------

/** Un CSV con comillas dobles (el que exporta bds/exportar_csv.py). */
const leerCsv = (texto: string): string[][] => {
	const filas: string[][] = [];
	let fila: string[] = [];
	let celda = '';
	let comillas = false;
	for (let i = 0; i < texto.length; i++) {
		const c = texto[i];
		if (comillas) {
			if (c === '"' && texto[i + 1] === '"') { celda += '"'; i++; }
			else if (c === '"') comillas = false;
			else celda += c;
		} else if (c === '"') comillas = true;
		else if (c === ',') { fila.push(celda); celda = ''; }
		else if (c === '\n' || c === '\r') {
			if (c === '\r' && texto[i + 1] === '\n') i++;
			fila.push(celda); filas.push(fila); fila = []; celda = '';
		} else celda += c;
	}
	if (celda || fila.length) { fila.push(celda); filas.push(fila); }
	return filas.filter((f) => f.some((x) => x.trim()));
};

const sinEtiquetas = (html: string): string =>
	html.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «Abril 2026» → «2026-04»; «2025» → «2025». */
const fechaDe = (texto: string): string => {
	const m = texto.toLowerCase().match(/([a-záéíóú]+)\s+(?:de\s+)?(\d{4})/);
	if (m && MESES.includes(m[1])) return `${m[2]}-${String(MESES.indexOf(m[1]) + 1).padStart(2, '0')}`;
	const anio = texto.match(/\d{4}/);
	if (!anio) throw new Error(`Sin fecha en «${texto}»`);
	return anio[0];
};

/** Minutos de lectura de un PDF (pdftotext, a 220 palabras por minuto). Sin pdftotext, null. */
const minutosDe = (ruta: string): number | null => {
	try {
		const texto = execFileSync('pdftotext', ['-q', ruta, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
		const palabras = texto.split(/\s+/).filter((p) => /\p{L}/u.test(p)).length;
		return Math.max(1, Math.round(palabras / 220));
	} catch {
		return null;
	}
};

const enLegado = (...partes: string[]): string => join(legado, ...partes);
const leer = (...partes: string[]): string => readFileSync(enLegado(...partes), 'utf8');

/** El archivo de la carpeta que coincide sin importar tildes (el repo tiene «macroeconomico» y «macroeconómico»). */
const buscarArchivo = (carpeta: string, nombre: string): string => {
	const normal = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
	const hallado = readdirSync(enLegado('pages', carpeta)).find((f) => normal(f) === normal(nombre));
	if (!hallado) throw new Error(`No está ${carpeta}/${nombre}`);
	return hallado;
};

// --- Lo que se lee del sitio viejo ------------------------------------------------------------------------------

type Obra = {
	tipo: 'escrito' | 'informe' | 'presentacion';
	titulo: string;
	serie?: string;
	numero?: number;
	fecha: string;
	lugar?: string;
	resumen?: string;
	carpeta: 'Escritos' | 'Presentaciones';
	archivo: string;
	urlVieja: string;
};

const SERIE_INFORMES = 'Informe de coyuntura macroeconómica';
const LUGAR_INFORMES = 'IIEP-Macro · FCE-UBA';

const leerPublicaciones = (): Obra[] => {
	const qmd = leer('pages', 'publicaciones.qmd');
	const items = [...qmd.matchAll(/<div class="pub-title">([\s\S]*?)<\/div>\s*<div class="pub-year">([\s\S]*?)<\/div>[\s\S]*?href="Escritos\/([^"]+)"/g)];
	// Dónde se presentó cada escrito propio, del CV.
	const lugares: Record<string, string> = {
		'Crisis y violencia': 'XVI Jornadas de Sociología · UBA-FSOC',
		'Estructura social y económica': 'XII Jornadas de Sociología · UNLP-FAHCE',
		'Transición hacia una heterogeneidad': 'XV Jornadas de Sociología · UBA-FSOC',
		'Historia, evolución y origen': 'XIV Jornadas de Sociología · UBA-FSOC',
	};
	return items.map(([, t, anio, archivo]) => {
		const titulo = sinEtiquetas(t);
		const marca = sinEtiquetas(anio);
		const numero = marca.match(/N°\s*(\d+)/);
		const urlVieja = `/pages/Escritos/${archivo}`;
		if (numero) {
			return { tipo: 'informe', titulo, serie: SERIE_INFORMES, numero: Number(numero[1]), fecha: fechaDe(marca), lugar: LUGAR_INFORMES, carpeta: 'Escritos', archivo: buscarArchivo('Escritos', archivo), urlVieja };
		}
		const lugar = Object.entries(lugares).find(([k]) => titulo.startsWith(k))?.[1] || '';
		return { tipo: 'escrito', titulo, fecha: fechaDe(marca), lugar, carpeta: 'Escritos', archivo: buscarArchivo('Escritos', archivo), urlVieja };
	});
};

/** Los informes cuyo PDF está en el repo pero no figuraban en la página vieja. Títulos de la portada de cada PDF. */
const INFORMES_NUEVOS: Array<[number, string, string]> = [
	[13, 'Frente al estancamiento, la baja de tasas todavía no da resultados', '2026-05'],
	[14, 'Las reservas crecen, pero todavía no hay acceso al mercado internacional de deuda', '2026-06'],
	[15, 'El PBI sigue creciendo de forma asimétrica', '2026-07'],
	[16, 'Propuesta de reformas del BCRA y la regla fiscal', '2026-08'],
];

const leerPresentaciones = (): Obra[] => {
	const qmd = leer('pages', 'presentaciones.qmd');
	const tarjetas = [...qmd.matchAll(/<div class="pres-title">([\s\S]*?)<\/div>\s*<div class="pres-sub">([\s\S]*?)<\/div>[\s\S]*?href="Presentaciones\/([^"]+)"/g)];
	const obras: Obra[] = tarjetas.map(([, t, sub, archivo]) => {
		const [lugar, cuando] = sinEtiquetas(sub).split(' · ');
		return { tipo: 'presentacion', titulo: sinEtiquetas(t), fecha: fechaDe(cuando || sub), lugar, carpeta: 'Presentaciones', archivo, urlVieja: `/pages/Presentaciones/${archivo}` };
	});
	// La de la UCA está en el repo y no figuraba en la página. Fecha: la del archivo (septiembre de 2026).
	obras.push({
		tipo: 'presentacion',
		titulo: 'Índice multidimensional de incertidumbre',
		resumen: 'Aplicación al análisis de la formación de activos externos en hogares y debate epistemológico. Basado en investigación conjunta con Pablo J. Mira, Gabriel Montes Rojas y Fernando Toledo.',
		fecha: '2026-09',
		lugar: 'Seminario UCA',
		carpeta: 'Presentaciones',
		archivo: 'Indice_Incertidumbre_Seminario_UCA.pptx',
		urlVieja: '/pages/Presentaciones/Indice_Incertidumbre_Seminario_UCA.pptx',
	});
	return obras;
};

type Entrada = { titulo: string; lugar: string; periodo: string; detalle: string };

const leerCv = (): Array<{ titulo: string; entradas: Entrada[] }> => {
	const qmd = leer('pages', 'cv.qmd');
	const secciones = [...qmd.matchAll(/<div class="cv-section" id="[^"]+">\s*<h2>\d+\.\s*([^<]+)<\/h2>([\s\S]*?)(?=<!--|<div class="cv-section"|```)/g)];
	return secciones.map(([, titulo, cuerpo]) => {
		const entradas: Entrada[] = [...cuerpo.matchAll(/<div class="cv-entry">([\s\S]*?)\n\s*<\/div>/g)].map(([, e]) => ({
			titulo: sinEtiquetas(e.match(/entry-title">([\s\S]*?)<\/div>/)?.[1] || ''),
			lugar: sinEtiquetas(e.match(/entry-org">([\s\S]*?)<\/div>/)?.[1] || ''),
			periodo: sinEtiquetas(e.match(/entry-period">([\s\S]*?)<\/div>/)?.[1] || ''),
			detalle: sinEtiquetas(e.match(/entry-desc">([\s\S]*?)<\/div>/)?.[1] || ''),
		}));
		if (!entradas.length) {
			// Habilidades e idiomas: un párrafo. Los idiomas, uno por línea («Inglés: nivel avanzado…»).
			const parrafo = sinEtiquetas(cuerpo.match(/<p>([\s\S]*?)<\/p>/)?.[1] || '');
			for (const linea of parrafo.split('\n').map((l) => l.trim()).filter(Boolean)) {
				const [t, ...resto] = linea.split(':');
				entradas.push(resto.length ? { titulo: t.trim(), lugar: '', periodo: '', detalle: resto.join(':').trim() } : { titulo: '', lugar: '', periodo: '', detalle: linea });
			}
		}
		return { titulo: titulo.trim(), entradas };
	});
};

// --- La importación ---------------------------------------------------------------------------------------------

const borrarContenido = (b: Base): void => {
	b.exec(`
		DELETE FROM prestamos; DELETE FROM libros; DELETE FROM obras; DELETE FROM cv_entradas; DELETE FROM cv_secciones;
		DELETE FROM paginas_versiones; DELETE FROM paginas; DELETE FROM redirecciones; DELETE FROM ajustes;
		INSERT INTO libros_busqueda(libros_busqueda) VALUES ('rebuild');
	`);
};

const importar = async (): Promise<void> => {
	const b = abrirBase();
	const libros = (b.prepare('SELECT COUNT(*) AS n FROM libros').get() as { n: number }).n;
	if (libros && !reemplazar) {
		console.error(`La base ya tiene ${libros} libros. Para importar de nuevo: node scripts/importar-legado.ts --reemplazar`);
		process.exit(1);
	}

	// Los archivos primero (sharp es asincrónico); después, todo lo demás en una transacción.
	const obras: Obra[] = [...leerPublicaciones(), ...leerPresentaciones()];
	for (const [numero, titulo, fecha] of INFORMES_NUEVOS) {
		if (obras.some((o) => o.tipo === 'informe' && o.numero === numero)) continue;
		const archivo = buscarArchivo('Escritos', `Informe macroeconómico N ${numero}.pdf`);
		obras.push({ tipo: 'informe', titulo, serie: SERIE_INFORMES, numero, fecha, lugar: LUGAR_INFORMES, carpeta: 'Escritos', archivo, urlVieja: `/pages/Escritos/${archivo}` });
	}
	const archivoDe = new Map<Obra, { id: number; minutos: number | null }>();
	for (const o of obras) {
		const ruta = enLegado('pages', o.carpeta, o.archivo);
		const guardado = await guardarArchivo(b, readFileSync(ruta), o.archivo);
		archivoDe.set(o, { id: guardado.id, minutos: o.carpeta === 'Escritos' ? minutosDe(ruta) : null });
	}
	const foto = await guardarArchivo(b, readFileSync(enLegado('img', 'foto.jpg')), 'foto.jpg');

	const csv = leerCsv(readFileSync(enLegado('bds', 'Biblioteca.csv'), 'utf8').replace(/^﻿/, ''));
	const [cabecera, ...filas] = csv;
	if (cabecera.join(',') !== 'Titulo,Autor,Editorial,Anio,Pais,Prestado') throw new Error(`Cabecera inesperada: ${cabecera.join(',')}`);
	const cv = leerCv();

	b.transaction(() => {
		if (reemplazar) borrarContenido(b);

		const insLibro = b.prepare('INSERT INTO libros (titulo, autor, editorial, anio, pais) VALUES (?, ?, ?, ?, ?)');
		const insPrestamo = b.prepare("INSERT INTO prestamos (libro_id, a_quien, desde, nota) VALUES (?, '', NULL, 'Prestado según el sitio anterior: falta anotar a quién y desde cuándo')");
		let prestados = 0;
		for (const [titulo, autor, editorial, anio, pais, prestado] of filas) {
			const n = Number.parseInt(anio, 10);
			const id = insLibro.run(titulo.trim(), autor.trim(), editorial.trim(), Number.isFinite(n) && n > 0 ? n : null, pais.trim()).lastInsertRowid;
			if (/^s[ií]/i.test(prestado.trim())) { insPrestamo.run(id); prestados++; }
		}

		const insObra = b.prepare(`INSERT INTO obras (slug, tipo, titulo, serie, numero, fecha, lugar, resumen_md, archivo_id, minutos_lectura)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
		const insRedir = b.prepare('INSERT OR REPLACE INTO redirecciones (desde, hacia) VALUES (?, ?)');
		for (const o of obras) {
			const slug = o.tipo === 'informe' ? `informe-coyuntura-${o.numero}` : slugDe(o.titulo);
			const { id, minutos } = archivoDe.get(o)!;
			insObra.run(slug, o.tipo, o.titulo, o.serie || '', o.numero ?? null, o.fecha, o.lugar || '', o.resumen || '', id, minutos);
			const destino = `/${o.tipo === 'presentacion' ? 'presentaciones' : 'escritos'}/${slug}`;
			insRedir.run(o.urlVieja, destino + (o.carpeta === 'Escritos' ? '.pdf' : '.pptx'));
		}

		const insSeccion = b.prepare('INSERT INTO cv_secciones (titulo, orden) VALUES (?, ?)');
		const insEntrada = b.prepare('INSERT INTO cv_entradas (seccion_id, titulo, lugar, periodo, detalle_md, orden) VALUES (?, ?, ?, ?, ?, ?)');
		cv.forEach((s, i) => {
			const sid = insSeccion.run(s.titulo, i + 1).lastInsertRowid;
			s.entradas.forEach((e, j) => insEntrada.run(sid, e.titulo, e.lugar, e.periodo, e.detalle, j + 1));
		});

		const insPagina = b.prepare('INSERT INTO paginas (slug, titulo, cuerpo_md) VALUES (?, ?, ?)');
		const insVersion = b.prepare('INSERT INTO paginas_versiones (slug, titulo, cuerpo_md) VALUES (?, ?, ?)');
		const paginas: Array<[string, string, string]> = [
			// La bajada es provisoria: la escribió el teniente a partir del CV, y Hermes la cambia desde el panel.
			['inicio', 'Hermes Fernández', 'Coordino los datos del área Macro del IIEP (FCE-UBA), enseño macroeconomía y estudio la estructura social y económica de América Latina.'],
			['vbiblioteca', 'Los libros de mi casa', 'Los que tienen la cinta están prestados. Si te interesa alguno, escribime.'],
			['escritos', 'Escritos', 'Ponencias, trabajos e informes en los que participé.'],
			['presentaciones', 'Presentaciones', ''],
			['cv', 'Currículum', ''],
		];
		for (const p of paginas) { insPagina.run(...p); insVersion.run(...p); }

		const insAjuste = b.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?)');
		insAjuste.run('volanta', 'Sociología · Economía · Datos');
		insAjuste.run('foto', String(foto.id));
		insAjuste.run('ciudad', 'Ciudad de Buenos Aires');
		// Sin teléfono: queda fuera de lo público hasta que Hermes diga.
		insAjuste.run('contacto', JSON.stringify({
			correo: 'hermesbv21@gmail.com',
			linkedin: 'https://www.linkedin.com/in/hermes-fernandez/',
			github: 'https://github.com/HermesBV/',
		}));

		for (const [desde, hacia] of [
			['/index.html', '/'], ['/pages/cv.html', '/cv'], ['/pages/publicaciones.html', '/escritos'],
			['/pages/presentaciones.html', '/presentaciones'], ['/pages/vbiblioteca.html', '/vbiblioteca'],
			['/bds/Biblioteca.csv', '/vbiblioteca'], ['/img/foto.jpg', '/'],
		]) insRedir.run(desde, hacia);

		b.prepare("UPDATE meta SET valor = CAST(valor AS INTEGER) + 1 WHERE clave = 'version_contenido'").run();
		console.log(`${filas.length} libros (${prestados} prestados), ${obras.length} obras, ${cv.length} secciones del CV, ${paginas.length} páginas.`);
	})();
};

await importar();
