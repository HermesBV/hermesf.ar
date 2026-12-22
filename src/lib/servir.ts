/** Servir archivos de datos/media: con ETag (el sha256), el tipo correcto y la descarga con el nombre original. */

import { createReadStream, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { carpetaMedia } from './config.ts';
import { obra } from './contenido.ts';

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

/** /media/<sha256>[-<ancho>].<ext>: el nombre cambia si cambia el archivo, así que se guarda en caché un año. */
export const servirMedia = (request: Request, archivo: string | undefined): Response => {
	const m = archivo?.match(/^([a-f0-9]{64})(?:-(\d{2,4}))?\.(pdf|pptx|png|jpg|webp|avif)$/);
	if (!m) return noEncontrado();
	return enviar(request, join(carpetaMedia, archivo!), m[3], { 'Cache-Control': 'public, max-age=31536000, immutable' }, `"${m[1]}${m[2] ? `-${m[2]}` : ''}"`);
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
