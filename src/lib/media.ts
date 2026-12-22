/**
 * Los archivos subidos (PDF, presentaciones, imágenes). Cada uno se guarda en datos/media/ con su sha256 como nombre,
 * así el nombre cambia si cambia el contenido y se puede guardar en caché para siempre. Las imágenes suman variantes
 * AVIF y WebP en tres anchos.
 */

import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { carpetaMedia, prepararCarpetas } from './config.ts';
import type { Base } from './db.ts';

export type Archivo = {
	id: number;
	sha256: string;
	nombre: string;
	tipo: string;
	bytes: number;
	extension: string;
	variantes: Variante[];
};

export type Variante = { ancho: number; formato: 'avif' | 'webp'; archivo: string };

/** Los tipos que se aceptan, reconocidos por su contenido y no por el nombre. Nunca SVG ni HTML. */
const FIRMAS: Array<{ tipo: string; extension: string; es: (b: Buffer) => boolean }> = [
	{ tipo: 'application/pdf', extension: 'pdf', es: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
	{ tipo: 'image/png', extension: 'png', es: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
	{ tipo: 'image/jpeg', extension: 'jpg', es: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
	{ tipo: 'image/webp', extension: 'webp', es: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
	{ tipo: 'image/avif', extension: 'avif', es: (b) => b.subarray(4, 12).toString('latin1') === 'ftypavif' },
	{
		// PPTX es un ZIP con [Content_Types].xml y ppt/ adentro.
		tipo: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
		extension: 'pptx',
		es: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && b.includes(Buffer.from('ppt/')),
	},
];

export const TAMANO_MAXIMO = 40 * 1024 * 1024;
const ANCHOS = [320, 640, 1280];

export const reconocerTipo = (contenido: Buffer): { tipo: string; extension: string } | null => {
	const firma = FIRMAS.find((f) => f.es(contenido));
	return firma ? { tipo: firma.tipo, extension: firma.extension } : null;
};

export const esImagen = (tipo: string): boolean => tipo.startsWith('image/');

/** Guarda un archivo (si ya estaba, devuelve el mismo) y, si es imagen, sus variantes. */
export const guardarArchivo = async (b: Base, contenido: Buffer, nombre: string, subidoPor: number | null = null): Promise<Archivo> => {
	if (contenido.length > TAMANO_MAXIMO) throw new Error('El archivo pasa de 40 MB');
	const reconocido = reconocerTipo(contenido);
	if (!reconocido) throw new Error('Tipo de archivo no permitido: se aceptan PDF, PPTX, PNG, JPG, WebP y AVIF');
	const sha256 = createHash('sha256').update(contenido).digest('hex');
	const existente = leerArchivoPorSha(b, sha256);
	if (existente) return existente;

	prepararCarpetas();
	const ruta = join(carpetaMedia, `${sha256}.${reconocido.extension}`);
	if (!existsSync(ruta)) writeFileSync(ruta, contenido, { mode: 0o640 });

	const variantes: Variante[] = [];
	if (esImagen(reconocido.tipo)) {
		const meta = await sharp(contenido).metadata();
		for (const ancho of ANCHOS.filter((a) => !meta.width || a <= meta.width * 1.25)) {
			for (const formato of ['avif', 'webp'] as const) {
				const archivo = `${sha256}-${ancho}.${formato}`;
				const destino = join(carpetaMedia, archivo);
				if (!existsSync(destino)) {
					await sharp(contenido).rotate().resize({ width: ancho, withoutEnlargement: true })[formato]({ quality: formato === 'avif' ? 55 : 78 }).toFile(destino);
				}
				variantes.push({ ancho, formato, archivo });
			}
		}
	}

	const id = Number(
		b.prepare('INSERT INTO archivos (sha256, nombre, tipo, bytes, extension, variantes, subido_por) VALUES (?, ?, ?, ?, ?, ?, ?)')
			.run(sha256, nombre, reconocido.tipo, contenido.length, reconocido.extension, JSON.stringify(variantes), subidoPor).lastInsertRowid,
	);
	return { id, sha256, nombre, tipo: reconocido.tipo, bytes: contenido.length, extension: reconocido.extension, variantes };
};

type FilaArchivo = Omit<Archivo, 'variantes'> & { variantes: string };
const deFila = (f: FilaArchivo | undefined): Archivo | null => (f ? { ...f, variantes: JSON.parse(f.variantes) } : null);

export const leerArchivoPorSha = (b: Base, sha256: string): Archivo | null =>
	deFila(b.prepare('SELECT id, sha256, nombre, tipo, bytes, extension, variantes FROM archivos WHERE sha256 = ?').get(sha256) as FilaArchivo | undefined);

export const leerArchivo = (b: Base, id: number): Archivo | null =>
	deFila(b.prepare('SELECT id, sha256, nombre, tipo, bytes, extension, variantes FROM archivos WHERE id = ?').get(id) as FilaArchivo | undefined);

export const rutaArchivo = (a: Pick<Archivo, 'sha256' | 'extension'>): string => join(carpetaMedia, `${a.sha256}.${a.extension}`);

/** La URL pública de una variante o del original (servidas desde /media, con caché larga). */
export const urlMedia = (archivo: string): string => `/media/${archivo}`;

/** srcset de una imagen para un formato. */
export const srcset = (a: Archivo, formato: 'avif' | 'webp'): string =>
	a.variantes.filter((v) => v.formato === formato).map((v) => `${urlMedia(v.archivo)} ${v.ancho}w`).join(', ');
