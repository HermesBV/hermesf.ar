/**
 * Los archivos subidos (PDF, presentaciones, imágenes). Cada uno se guarda en datos/media/ con su sha256 como nombre,
 * así el nombre cambia si cambia el contenido y se puede guardar en caché para siempre. Las imágenes suman variantes
 * AVIF y WebP en tres anchos.
 */

import { createHash } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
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

export const TAMANO_MAXIMO = 45 * 1024 * 1024;
const ANCHOS = [320, 640, 1280];

export const reconocerTipo = (contenido: Buffer): { tipo: string; extension: string } | null => {
	const firma = FIRMAS.find((f) => f.es(contenido));
	return firma ? { tipo: firma.tipo, extension: firma.extension } : null;
};

export const esImagen = (tipo: string): boolean => tipo.startsWith('image/');

/** Las imágenes, hasta 40 megapíxeles (una foto de cámara grande): más que eso no se procesa. */
const MAX_PIXELES = 40_000_000;
/** Lo que pueden ocupar todos los archivos juntos (HERMESFAR_MEDIA_CUOTA_MB, por omisión 2 GB). */
export const cuotaMedia = (): number => (Number(process.env.HERMESFAR_MEDIA_CUOTA_MB) || 2048) * 1024 * 1024;
export const espacioUsado = (b: Base): number => (b.prepare('SELECT COALESCE(SUM(bytes), 0) AS n FROM archivos').get() as { n: number }).n;

/** Un archivo que no se guarda, con un mensaje para la persona (nunca el error interno). */
export class ArchivoRechazado extends Error {}

/**
 * Una imagen se guarda re-codificada en su mismo formato, girada como corresponde y sin metadatos: sin EXIF, sin la
 * ubicación GPS del celular, sin datos de la cámara. Así el original que se publica es tan limpio como las variantes.
 */
const limpiarImagen = async (contenido: Buffer, extension: string): Promise<Buffer> => {
	// Los metadatos se leen sin decodificar la imagen: alcanza para saber su tamaño antes de procesarla.
	const meta = await sharp(contenido).metadata();
	if (!meta.width || !meta.height || meta.width * meta.height > MAX_PIXELES) throw new ArchivoRechazado('La imagen es demasiado grande: hasta 40 megapíxeles.');
	const girada = sharp(contenido, { limitInputPixels: MAX_PIXELES }).rotate();
	const salida = extension === 'jpg' ? girada.jpeg({ quality: 90, mozjpeg: true })
		: extension === 'png' ? girada.png()
			: extension === 'webp' ? girada.webp({ quality: 90 })
				: girada.avif({ quality: 65 });
	return salida.toBuffer();
};

/**
 * Guarda un archivo (si ya estaba, devuelve el mismo) y, si es imagen, sus variantes. Todo se procesa antes de escribir;
 * si algo falla, se borra lo que se haya escrito.
 */
export const guardarArchivo = async (b: Base, contenido: Buffer, nombre: string, subidoPor: number | null = null): Promise<Archivo> => {
	if (contenido.length > TAMANO_MAXIMO) throw new ArchivoRechazado('El archivo pasa de 45 MB');
	const reconocido = reconocerTipo(contenido);
	if (!reconocido) throw new ArchivoRechazado('Tipo de archivo no permitido: se aceptan PDF, PPTX, PNG, JPG, WebP y AVIF');
	let datos = contenido;
	if (esImagen(reconocido.tipo)) {
		try {
			datos = await limpiarImagen(contenido, reconocido.extension);
		} catch (e) {
			throw e instanceof ArchivoRechazado ? e : new ArchivoRechazado('La imagen no se pudo leer: puede estar dañada.');
		}
	}
	const sha256 = createHash('sha256').update(datos).digest('hex');
	const existente = leerArchivoPorSha(b, sha256);
	if (existente) return existente;
	if (espacioUsado(b) + datos.length > cuotaMedia()) throw new ArchivoRechazado('No queda lugar para archivos nuevos. Avisale a Hermes.');

	prepararCarpetas();
	const escritos: string[] = [];
	const escribir = (destino: string): boolean => { if (existsSync(destino)) return false; escritos.push(destino); return true; };
	try {
		const variantes: Variante[] = [];
		if (esImagen(reconocido.tipo)) {
			const meta = await sharp(datos, { limitInputPixels: MAX_PIXELES }).metadata();
			for (const ancho of ANCHOS.filter((a) => !meta.width || a <= meta.width * 1.25)) {
				for (const formato of ['avif', 'webp'] as const) {
					const archivo = `${sha256}-${ancho}.${formato}`;
					const destino = join(carpetaMedia, archivo);
					if (escribir(destino)) {
						await sharp(datos, { limitInputPixels: MAX_PIXELES }).resize({ width: ancho, withoutEnlargement: true })[formato]({ quality: formato === 'avif' ? 55 : 78 }).toFile(destino);
					}
					variantes.push({ ancho, formato, archivo });
				}
			}
		}
		const ruta = join(carpetaMedia, `${sha256}.${reconocido.extension}`);
		if (escribir(ruta)) writeFileSync(ruta, datos, { mode: 0o640 });
		const id = Number(
			b.prepare('INSERT INTO archivos (sha256, nombre, tipo, bytes, extension, variantes, subido_por) VALUES (?, ?, ?, ?, ?, ?, ?)')
				.run(sha256, nombre, reconocido.tipo, datos.length, reconocido.extension, JSON.stringify(variantes), subidoPor).lastInsertRowid,
		);
		return { id, sha256, nombre, tipo: reconocido.tipo, bytes: datos.length, extension: reconocido.extension, variantes };
	} catch (e) {
		for (const f of escritos) rmSync(f, { force: true });
		throw e instanceof ArchivoRechazado ? e : new ArchivoRechazado('No se pudo guardar el archivo.');
	}
};

type FilaArchivo = Omit<Archivo, 'variantes'> & { variantes: string };
const deFila = (f: FilaArchivo | undefined): Archivo | null => (f ? { ...f, variantes: JSON.parse(f.variantes) } : null);

export const leerArchivoPorSha = (b: Base, sha256: string): Archivo | null =>
	deFila(b.prepare('SELECT id, sha256, nombre, tipo, bytes, extension, variantes FROM archivos WHERE sha256 = ?').get(sha256) as FilaArchivo | undefined);

export const leerArchivo = (b: Base, id: number): Archivo | null =>
	deFila(b.prepare('SELECT id, sha256, nombre, tipo, bytes, extension, variantes FROM archivos WHERE id = ?').get(id) as FilaArchivo | undefined);

export const rutaArchivo = (a: Pick<Archivo, 'sha256' | 'extension'>): string => join(carpetaMedia, `${a.sha256}.${a.extension}`);

/**
 * Quita de la base un PDF o una presentación que ya no es de ninguna obra, y devuelve sus rutas en disco para borrarlas
 * después de la transacción (`borrarDelDisco`). Las imágenes no se tocan: un texto puede tenerlas puestas.
 */
export const soltarArchivo = (b: Base, id: number | null): string[] => {
	if (!id) return [];
	const a = leerArchivo(b, id);
	if (!a || esImagen(a.tipo)) return [];
	const usado = b.prepare("SELECT EXISTS (SELECT 1 FROM obras WHERE archivo_id = ?) OR EXISTS (SELECT 1 FROM ajustes WHERE clave = 'foto' AND valor = CAST(? AS TEXT)) AS si").get(id, id) as { si: number };
	if (usado.si) return [];
	b.prepare('DELETE FROM archivos WHERE id = ?').run(id);
	return [rutaArchivo(a), ...a.variantes.map((v) => join(carpetaMedia, v.archivo))];
};

export const borrarDelDisco = (rutas: string[]): void => {
	for (const r of rutas) {
		try { rmSync(r, { force: true }); } catch (e) { console.error(`No se pudo borrar ${r}:`, e); }
	}
};

/** La URL pública de una variante o del original (servidas desde /media, con caché larga). */
export const urlMedia = (archivo: string): string => `/media/${archivo}`;

/** srcset de una imagen para un formato. */
export const srcset = (a: Archivo, formato: 'avif' | 'webp'): string =>
	a.variantes.filter((v) => v.formato === formato).map((v) => `${urlMedia(v.archivo)} ${v.ancho}w`).join(', ');
