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

/** Todo el texto de los <t> de un fragmento (un texto compartido puede venir en varios tramos con formato). */
const textoDe = (xml: string): string => entidades([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

const columna = (ref: string): number => {
	let n = 0;
	for (const c of ref.replace(/\d+$/, '')) n = n * 26 + (c.charCodeAt(0) - 64);
	return n - 1;
};

export const leerXlsx = (contenido: Buffer): string[][] => {
	const zip = archivosDelZip(contenido);
	const leer = (nombre: string): string | null => (zip.has(nombre) ? zip.get(nombre)!().toString('utf8') : null);
	const compartidos = [...(leer('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDe(m[1]));
	// La primera hoja según el libro (no siempre se llama sheet1).
	const libro = leer('xl/workbook.xml') || '';
	const relaciones = leer('xl/_rels/workbook.xml.rels') || '';
	const idHoja = libro.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
	const destino = idHoja ? relaciones.match(new RegExp(`<Relationship\\b[^>]*Id="${idHoja}"[^>]*Target="([^"]+)"`))?.[1] : null;
	const ruta = destino ? (destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`) : 'xl/worksheets/sheet1.xml';
	const hoja = leer(ruta) ?? leer('xl/worksheets/sheet1.xml');
	if (!hoja) throw new Error('El Excel no tiene hojas');
	// Una biblioteca de miles de libros ocupa pocos MB de XML; más que esto no es una planilla de la biblioteca.
	if (hoja.length > 8 * 1024 * 1024) throw new Error('La hoja es demasiado grande');

	const filas: string[][] = [];
	for (const [, cuerpoFila] of hoja.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
		const fila: string[] = [];
		for (const [, atributos, cuerpo] of cuerpoFila.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
			const ref = atributos.match(/\br="([A-Z]+\d+)"/)?.[1];
			const tipo = atributos.match(/\bt="([^"]+)"/)?.[1];
			const v = cuerpo?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
			let valor = '';
			if (tipo === 's' && v !== undefined) valor = compartidos[Number(v)] ?? '';
			else if (tipo === 'inlineStr') valor = textoDe(cuerpo || '');
			else if (v !== undefined) valor = entidades(v);
			const i = ref ? columna(ref) : fila.length;
			while (fila.length < i) fila.push('');
			fila[i] = valor.trim();
		}
		if (fila.some((x) => x)) filas.push(fila);
		if (filas.length > MAX_FILAS) throw new Error(`La planilla pasa de ${MAX_FILAS} filas`);
	}
	return filas;
};

/** Lee un archivo subido: XLSX por su firma de ZIP; si no, CSV en UTF-8. */
export const leerPlanilla = (contenido: Buffer): string[][] =>
	contenido.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ? leerXlsx(contenido) : leerCsv(contenido.toString('utf8'));
