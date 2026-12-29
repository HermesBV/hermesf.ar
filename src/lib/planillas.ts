/**
 * Leer planillas sin dependencias: CSV (con comillas dobles) y XLSX (la primera hoja). Un XLSX es un ZIP con XML
 * adentro: se lee el directorio central del ZIP, se descomprime con node:zlib (con tope de tamaño, contra archivos
 * bomba) y se sacan las celdas de la hoja con sus textos compartidos.
 */

import { inflateRawSync } from 'node:zlib';

export const MAX_FILAS = 5000;
const MAX_DESCOMPRIMIDO = 30 * 1024 * 1024;

export const leerCsv = (texto: string): string[][] => {
	const filas: string[][] = [];
	let fila: string[] = [];
	let celda = '';
	let comillas = false;
	const t = texto.replace(/^﻿/, '');
	for (let i = 0; i < t.length; i++) {
		const c = t[i];
		if (comillas) {
			if (c === '"' && t[i + 1] === '"') { celda += '"'; i++; }
			else if (c === '"') comillas = false;
			else celda += c;
		} else if (c === '"') comillas = true;
		else if (c === ',' || c === ';') { fila.push(celda); celda = ''; }
		else if (c === '\n' || c === '\r') {
			if (c === '\r' && t[i + 1] === '\n') i++;
			fila.push(celda); filas.push(fila); fila = []; celda = '';
		} else celda += c;
		if (filas.length > MAX_FILAS) throw new Error(`La planilla pasa de ${MAX_FILAS} filas`);
	}
	if (celda || fila.length) { fila.push(celda); filas.push(fila); }
	return filas.filter((f) => f.some((x) => x.trim()));
};

// --- ZIP ------------------------------------------------------------------------------------------------------

const archivosDelZip = (zip: Buffer): Map<string, () => Buffer> => {
	// El final del directorio central está en los últimos 22 bytes (más un comentario de hasta 64 KB).
	let fin = -1;
	for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
		if (zip.readUInt32LE(i) === 0x06054b50) { fin = i; break; }
	}
	if (fin < 0) throw new Error('No es un archivo de Excel (.xlsx) válido');
	const cantidad = zip.readUInt16LE(fin + 10);
	let p = zip.readUInt32LE(fin + 16);
	const archivos = new Map<string, () => Buffer>();
	for (let i = 0; i < cantidad; i++) {
		if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('El archivo de Excel está dañado');
		const metodo = zip.readUInt16LE(p + 10);
		const comprimido = zip.readUInt32LE(p + 20);
		const largoNombre = zip.readUInt16LE(p + 28);
		const largoExtra = zip.readUInt16LE(p + 30);
		const largoComentario = zip.readUInt16LE(p + 32);
		const local = zip.readUInt32LE(p + 42);
		const nombre = zip.subarray(p + 46, p + 46 + largoNombre).toString('utf8');
		archivos.set(nombre, () => {
			const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
			const datos = zip.subarray(inicio, inicio + comprimido);
			if (metodo === 0) return datos;
			if (metodo === 8) return inflateRawSync(datos, { maxOutputLength: MAX_DESCOMPRIMIDO });
			throw new Error('El archivo de Excel usa una compresión que no se puede leer');
		});
		p += 46 + largoNombre + largoExtra + largoComentario;
	}
	return archivos;
};

// --- XLSX -----------------------------------------------------------------------------------------------------

const entidades = (s: string): string =>
	s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
		.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
		.replace(/&amp;/g, '&');

/** Las columnas que se leen: la planilla de la biblioteca usa una decena; más no es una planilla de la biblioteca. */
const MAX_COLUMNAS = 200;

/**
 * Los elementos `<etiqueta …>cuerpo</etiqueta>` (o `<etiqueta …/>`) de un XML, en orden, recorriéndolo una sola vez con
 * indexOf: sin expresiones regulares sobre el texto entero, que con etiquetas sin cerrar tardarían el cuadrado.
 */
function* elementos(xml: string, etiqueta: string): Generator<{ atributos: string; cuerpo: string | null }> {
	const abre = `<${etiqueta}`;
	const cierra = `</${etiqueta}>`;
	let p = 0;
	while ((p = xml.indexOf(abre, p)) !== -1) {
		const siguiente = xml[p + abre.length];
		// «<c» no es «<cols»: después del nombre va un espacio, «>» o «/».
		if (siguiente !== '>' && siguiente !== '/' && !/\s/.test(siguiente ?? '')) { p += abre.length; continue; }
		const finApertura = xml.indexOf('>', p);
		if (finApertura === -1) return;
		const atributos = xml.slice(p + abre.length, finApertura);
		if (atributos.endsWith('/')) { yield { atributos: atributos.slice(0, -1), cuerpo: null }; p = finApertura + 1; continue; }
		const fin = xml.indexOf(cierra, finApertura + 1);
		if (fin === -1) return; // sin cerrar: lo que sigue no se lee
		yield { atributos, cuerpo: xml.slice(finApertura + 1, fin) };
		p = fin + cierra.length;
	}
}

const atributo = (atributos: string, nombre: string): string | undefined =>
	atributos.match(new RegExp(`(?:^|\\s)${nombre}="([^"]*)"`))?.[1];

/** Todo el texto de los <t> de un fragmento (un texto compartido puede venir en varios tramos con formato). */
const textoDe = (xml: string): string => entidades([...elementos(xml, 't')].map((e) => e.cuerpo ?? '').join(''));

/** La columna de una referencia («B7» → 1). Hasta tres letras, como Excel, y dentro del tope. */
const columna = (ref: string): number => {
	const letras = ref.match(/^([A-Z]{1,3})\d+$/)?.[1];
	if (!letras) throw new Error('La planilla tiene una celda que no se puede leer');
	let n = 0;
	for (const c of letras) n = n * 26 + (c.charCodeAt(0) - 64);
	if (n > MAX_COLUMNAS) throw new Error('La planilla tiene demasiadas columnas');
	return n - 1;
};

export const leerXlsx = (contenido: Buffer): string[][] => {
	const zip = archivosDelZip(contenido);
	const leer = (nombre: string): string | null => (zip.has(nombre) ? zip.get(nombre)!().toString('utf8') : null);
	const compartidos = [...elementos(leer('xl/sharedStrings.xml') || '', 'si')].map((e) => textoDe(e.cuerpo ?? ''));
	// La primera hoja según el libro (no siempre se llama sheet1).
	const libro = leer('xl/workbook.xml') || '';
	const relaciones = leer('xl/_rels/workbook.xml.rels') || '';
	const primera = elementos(libro, 'sheet').next();
	const idHoja = primera.done ? undefined : atributo(primera.value.atributos, 'r:id');
	let destino: string | undefined;
	for (const r of elementos(relaciones, 'Relationship')) {
		if (idHoja && atributo(r.atributos, 'Id') === idHoja) { destino = atributo(r.atributos, 'Target'); break; }
	}
	const ruta = destino ? (destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`) : 'xl/worksheets/sheet1.xml';
	const hoja = leer(ruta) ?? leer('xl/worksheets/sheet1.xml');
	if (!hoja) throw new Error('El Excel no tiene hojas');
	// Una biblioteca de miles de libros ocupa pocos MB de XML; más que esto no es una planilla de la biblioteca.
	if (hoja.length > 8 * 1024 * 1024) throw new Error('La hoja es demasiado grande');

	const filas: string[][] = [];
	for (const { cuerpo: cuerpoFila } of elementos(hoja, 'row')) {
		const fila: string[] = [];
		for (const { atributos, cuerpo } of elementos(cuerpoFila ?? '', 'c')) {
			const ref = atributo(atributos, 'r');
			const tipo = atributo(atributos, 't');
			const vElem = cuerpo ? elementos(cuerpo, 'v').next() : null;
			const v = vElem && !vElem.done ? (vElem.value.cuerpo ?? '') : undefined;
			let valor = '';
			if (tipo === 's' && v !== undefined) valor = compartidos[Number(v)] ?? '';
			else if (tipo === 'inlineStr') valor = textoDe(cuerpo || '');
			else if (v !== undefined) valor = entidades(v);
			const i = ref ? columna(ref) : fila.length;
			if (i >= MAX_COLUMNAS) throw new Error('La planilla tiene demasiadas columnas');
			fila[i] = valor.trim();
		}
		const completa = Array.from(fila, (x) => x ?? '');
		if (completa.some((x) => x)) filas.push(completa);
		if (filas.length > MAX_FILAS) throw new Error(`La planilla pasa de ${MAX_FILAS} filas`);
	}
	return filas;
};

/** Lee un archivo subido: XLSX por su firma de ZIP; si no, CSV en UTF-8. */
export const leerPlanilla = (contenido: Buffer): string[][] =>
	contenido.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ? leerXlsx(contenido) : leerCsv(contenido.toString('utf8'));
