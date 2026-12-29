/**
 * Los informes de coyuntura macroeconómica del IIEP, en los que Hermes colabora. El scraper revisa la página del IIEP
 * y publica los informes nuevos con la misma estructura que los anteriores (tipo informe, serie, número, mes,
 * colaboración). La directriz completa: docs/directrices-hermes.md.
 *
 * Lo que garantiza:
 * - **Nunca publica algo a medias.** Primero baja y verifica todo (la página, el PDF, el número dentro del PDF, que
 *   Hermes figure como colaborador); recién si todo está bien publica, en una sola transacción.
 * - **Si la página cambia y no la entiende, falla avisando** (ErrorEstructura), sin publicar nada.
 * - **Si no hay nada nuevo, no hace nada.**
 * - Los números nuevos tienen que ser los que siguen al último publicado, sin huecos.
 *
 * El mes no se toma de la página (cita informes anteriores y a veces se equivoca): la serie es mensual desde el N° 1
 * (mayo de 2025), así que el N° n es mayo de 2025 más n − 1 meses. Se contrasta con la fecha de publicación del post.
 */

import { db, escribirContenido } from './db.ts';
import { guardarArchivo, type Archivo } from './media.ts';
import { minutosDeLectura } from './edicion.ts';

export const LISTADO = 'https://economicas.uba.ar/iiep/informes-y-reportes/macro/';
export const SERIE = 'Informe de coyuntura macroeconómica';
export const LUGAR = 'IIEP-Macro · FCE-UBA';
export const COLABORADOR = 'Hermes Fernández';
const HOST = 'economicas.uba.ar';
const MAX_NUEVOS = 12;
const MAX_PDF = 40 * 1024 * 1024;

export class ErrorEstructura extends Error {}

export type Candidato = { url: string; titulo: string };
export type InformeRemoto = { numero: number; titulo: string; fecha: string; pdfUrl: string; pagina: string };
export type Dependencias = {
	/** Trae una página como texto. */
	obtener: (url: string) => Promise<string>;
	/** Trae un archivo como bytes. */
	bajar: (url: string) => Promise<Buffer>;
	/** El texto del PDF (pdftotext). */
	textoDelPdf: (pdf: Buffer) => string;
};

const entidades = (s: string): string =>
	s.replace(/&#8211;|&ndash;/g, '–').replace(/&#8212;|&mdash;/g, '—').replace(/&#8217;|&rsquo;/g, '’').replace(/&#8220;|&ldquo;/g, '“')
		.replace(/&#8221;|&rdquo;/g, '”').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');

/** Una dirección del sitio del IIEP: https, el puerto de siempre, el host y la carpeta /iiep/. */
export const esDelIiep = (url: string): boolean => {
	try {
		const u = new URL(url);
		return u.protocol === 'https:' && u.port === '' && !u.username && !u.password && u.hostname.replace(/^www\./, '') === HOST && u.pathname.startsWith('/iiep/');
	} catch { return false; }
};

/** El mes de un informe por su número: el N° 1 es mayo de 2025. */
export const mesDelNumero = (numero: number): string => {
	const meses = 2025 * 12 + 4 + (numero - 1);
	return `${Math.floor(meses / 12)}-${String((meses % 12) + 1).padStart(2, '0')}`;
};

/** Los informes del listado, en el orden de la página (el más nuevo primero). */
export const parsearListado = (html: string): Candidato[] => {
	// Cada informe tiene su título y un «Ver más» que llevan a la misma página.
	const conVerMas = new Set([...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>\s*Ver más\s*<\/a>/gi)].map((m) => m[1]));
	const vistos = new Set<string>();
	const lista: Candidato[] = [];
	for (const [, url, cuerpo] of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
		if (!conVerMas.has(url) || vistos.has(url) || !esDelIiep(url)) continue;
		const titulo = entidades(cuerpo.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
		if (!titulo || /^ver más$/i.test(titulo)) continue;
		vistos.add(url);
		lista.push({ url, titulo });
	}
	if (!lista.length) throw new ErrorEstructura('El listado del IIEP no tiene informes reconocibles: la página cambió.');
	return lista;
};

/** El informe de su página: el número (el PDF de número más alto: los demás son referencias), el título y el PDF. */
export const parsearInforme = (html: string, pagina: string): InformeRemoto => {
	const pdfs = [...html.matchAll(/href="([^"]*\/wp-content\/uploads\/(?:[^"/]*\/)*Informe[-_]?Macro(?:economico)?[-_]?N[-_]?(\d{1,3})\.pdf)"/gi)]
		.map((m) => ({ url: m[1], numero: Number(m[2]) }))
		.filter((p) => esDelIiep(p.url));
	if (!pdfs.length) throw new ErrorEstructura(`La página ${pagina} no tiene el PDF del informe.`);
	const propio = pdfs.reduce((a, b) => (b.numero > a.numero ? b : a));
	const og = html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1];
	const titulo = og ? entidades(og).replace(/\s+[-–—]\s+IIEP.*$/i, '').trim() : '';
	if (titulo.length < 5 || titulo.length > 300) throw new ErrorEstructura(`La página ${pagina} no tiene un título reconocible.`);
	const fecha = mesDelNumero(propio.numero);
	const publicado = html.match(/article:published_time"\s+content="([^"]+)"/i)?.[1];
	if (publicado) {
		const distancia = Math.abs(new Date(publicado).getTime() - new Date(`${fecha}-15T00:00:00Z`).getTime());
		if (distancia > 50 * 86400_000) throw new ErrorEstructura(`El N° ${propio.numero} se publicó el ${publicado.slice(0, 10)}, lejos de ${fecha}: la numeración no cierra.`);
	}
	return { numero: propio.numero, titulo, fecha, pdfUrl: propio.url, pagina };
};

/** Verifica el PDF: que sea un PDF, que diga su número y que Hermes figure como colaborador. */
export const verificarPdf = (pdf: Buffer, numero: number, textoDelPdf: Dependencias['textoDelPdf']): { esDeHermes: boolean } => {
	if (pdf.length > MAX_PDF) throw new ErrorEstructura(`El PDF del N° ${numero} pasa de 40 MB.`);
	if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ErrorEstructura(`Lo que bajó como PDF del N° ${numero} no es un PDF.`);
	const texto = textoDelPdf(pdf).replace(/\s+/g, ' ');
	if (!new RegExp(`coyuntura macroecon[oó]mica N[°º]\\s*${numero}\\b`, 'i').test(texto)) throw new ErrorEstructura(`El PDF no dice «N° ${numero}» en la portada.`);
	return { esDeHermes: texto.includes(COLABORADOR) };
};

/** El último número ya visto: el publicado más alto, o uno omitido porque Hermes no colaboró en él. */
export const ultimoPublicado = (): number => {
	const publicado = (db().prepare("SELECT COALESCE(MAX(numero), 0) AS n FROM obras WHERE tipo = 'informe'").get() as { n: number }).n;
	const omitido = (db().prepare("SELECT COALESCE(MAX(CAST(substr(clave, 17) AS INTEGER)), 0) AS n FROM vigilancia WHERE clave LIKE 'informe-omitido-%'").get() as { n: number }).n;
	return Math.max(publicado, omitido);
};

export type Preparado = InformeRemoto & { pdf: Buffer; esDeHermes: boolean };

/**
 * Busca los informes posteriores al último publicado y los deja bajados y verificados, sin publicar nada. Recorre el
 * listado desde el más nuevo y se detiene en el primero que ya está.
 */
export const prepararNuevos = async (dep: Dependencias, ultimo = ultimoPublicado()): Promise<Preparado[]> => {
	const candidatos = parsearListado(await dep.obtener(LISTADO));
	const nuevos: InformeRemoto[] = [];
	for (const c of candidatos) {
		const informe = parsearInforme(await dep.obtener(c.url), c.url);
		if (informe.numero <= ultimo) break;
		nuevos.push(informe);
		if (nuevos.length > MAX_NUEVOS) throw new ErrorEstructura(`Hay más de ${MAX_NUEVOS} informes nuevos: algo no cierra con la numeración.`);
	}
	nuevos.sort((a, b) => a.numero - b.numero);
	nuevos.forEach((inf, i) => {
		if (inf.numero !== ultimo + 1 + i) throw new ErrorEstructura(`Los informes nuevos no siguen al N° ${ultimo}: llegaron ${nuevos.map((x) => x.numero).join(', ')}.`);
	});
	const preparados: Preparado[] = [];
	for (const inf of nuevos) {
		const pdf = await dep.bajar(inf.pdfUrl);
		preparados.push({ ...inf, pdf, ...verificarPdf(pdf, inf.numero, dep.textoDelPdf) });
	}
	return preparados;
};

export type Publicacion = { publicados: number[]; omitidos: number[] };

/**
 * Publica lo preparado: los archivos y después todas las obras en una sola transacción. Un informe en el que Hermes no
 * figura como colaborador no se publica, pero se anota como visto para que la numeración siga.
 */
export const publicar = async (preparados: Preparado[]): Promise<Publicacion> => {
	const deHermes = preparados.filter((p) => p.esDeHermes);
	const archivos: Array<[Preparado, Archivo]> = [];
	for (const p of deHermes) archivos.push([p, await guardarArchivo(db(), p.pdf, `Informe macroeconómico N ${p.numero}.pdf`)]);
	const minutos = await Promise.all(archivos.map(([, a]) => minutosDeLectura(a)));
	escribirContenido((b) => {
		const ins = b.prepare(`INSERT INTO obras (slug, tipo, rol, titulo, serie, numero, fecha, lugar, archivo_id, minutos_lectura, fuente)
			VALUES (?, 'informe', 'colaborador', ?, ?, ?, ?, ?, ?, ?, ?)`);
		archivos.forEach(([p, a], i) => ins.run(`informe-coyuntura-${p.numero}`, p.titulo, SERIE, p.numero, p.fecha, LUGAR, a.id, minutos[i], p.pagina));
		const omitir = b.prepare('INSERT OR REPLACE INTO vigilancia (clave, valor) VALUES (?, ?)');
		for (const p of preparados.filter((x) => !x.esDeHermes)) omitir.run(`informe-omitido-${p.numero}`, p.titulo);
	});
	return { publicados: deHermes.map((p) => p.numero), omitidos: preparados.filter((p) => !p.esDeHermes).map((p) => p.numero) };
};
