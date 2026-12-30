/** Servir archivos de datos/media: con ETag (el sha256), el tipo correcto y la descarga con el nombre original. */

import { createReadStream, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { carpetaMedia } from './config.ts';
import { obra } from './contenido.ts';
import { db } from './db.ts';

const TIPOS: Record<string, string> = {
	pdf: 'application/pdf',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	png: 'image/png',
	jpg: 'image/jpeg',
	webp: 'image/webp',
	avif: 'image/avif',
};

const noEncontrado = (): Response => new Response('No está.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

const enviar = (request: Request, ruta: string, extension: string, cabeceras: Record<string, string>, etag: string): Response => {
	if (!existsSync(ruta)) return noEncontrado();
	if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ETag: etag, ...cabeceras } });
	const cuerpo = request.method === 'HEAD' ? null : (Readable.toWeb(createReadStream(ruta)) as ReadableStream);
	return new Response(cuerpo, {
		headers: {
			'Content-Type': TIPOS[extension] || 'application/octet-stream',
			'Content-Length': String(statSync(ruta).size),
			'X-Content-Type-Options': 'nosniff',
			ETag: etag,
			...cabeceras,
		},
	});
};

/**
 * Un PDF o una presentación se sirve solo si es de una obra que se ve: publicada, o, para quien edita el contenido,
 * también oculta. Uno que no es de ninguna obra (la obra se borró, o se le cambió el archivo) no se sirve a nadie.
 */
const documentoVisible = (sha256: string, extension: string, veOcultas: boolean): boolean =>
	!!db().prepare(`SELECT 1 FROM obras o JOIN archivos a ON a.id = o.archivo_id
		WHERE a.sha256 = ? AND a.extension = ? AND (o.publicada = 1 OR ?) LIMIT 1`).get(sha256, extension, veOcultas ? 1 : 0);

/**
 * /media/<sha256>[-<ancho>].<ext>. Las imágenes (la foto, las de los textos) son públicas y su nombre cambia si cambia
 * el archivo: van a la caché por un año. Los PDF y las presentaciones, solo con su obra visible, y sin caché larga:
 * si la obra se oculta o se borra, deja de servirse enseguida.
 */
export const servirMedia = (request: Request, archivo: string | undefined, veOcultas = false): Response => {
	const m = archivo?.match(/^([a-f0-9]{64})(?:-(\d{2,4}))?\.(pdf|pptx|png|jpg|webp|avif)$/);
	if (!m) return noEncontrado();
	const etag = `"${m[1]}${m[2] ? `-${m[2]}` : ''}"`;
	if (m[3] === 'pdf' || m[3] === 'pptx') {
		if (m[2] || !documentoVisible(m[1], m[3], veOcultas)) return noEncontrado();
		return enviar(request, join(carpetaMedia, archivo!), m[3], { 'Cache-Control': 'public, max-age=0, must-revalidate' }, etag);
	}
	return enviar(request, join(carpetaMedia, archivo!), m[3], { 'Cache-Control': 'public, max-age=31536000, immutable' }, etag);
};

/** /escritos/<slug>.pdf o /presentaciones/<slug>.pptx: el archivo de una obra publicada, con su nombre original. */
export const servirObra = (request: Request, parametro: string | undefined, carpeta: 'escritos' | 'presentaciones'): Response => {
	const m = parametro?.match(/^([a-z0-9-]+)\.(pdf|pptx)$/);
	if (!m) return noEncontrado();
	const o = obra(m[1]);
	if (!o || !o.sha256 || o.extension !== m[2] || (carpeta === 'presentaciones') !== (o.tipo === 'presentacion')) return noEncontrado();
	const nombre = o.nombre_archivo || `${o.slug}.${o.extension}`;
	const disposicion = `${o.extension === 'pdf' ? 'inline' : 'attachment'}; filename="${nombre.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
	return enviar(request, join(carpetaMedia, `${o.sha256}.${o.extension}`), o.extension, {
		'Cache-Control': 'public, max-age=0, must-revalidate',
		'Content-Disposition': disposicion,
	}, `"${o.sha256}"`);
};
