/**
 * Lo que pasa en cada pedido, en orden:
 * 1. Las direcciones del sitio viejo redirigen a las nuevas (301).
 * 2. Se lee la sesión.
 * 3. Todo lo que escribe (POST y demás) tiene que venir del propio sitio (cabecera Origin).
 * 4. El panel y la API privada piden haber entrado.
 * 5. Las páginas públicas se sirven de la caché en memoria (con ETag), si nadie entró.
 * 6. Toda respuesta lleva las cabeceras de seguridad.
 */

import { defineMiddleware } from 'astro:middleware';
import { guardarCache, leerCache } from './lib/cache.ts';
import { enProduccion, origenes } from './lib/config.ts';
import { db } from './lib/db.ts';
import { COOKIE_SESION, leerSesion } from './lib/acceso/sesiones.ts';

const PUBLICAS = /^\/(?:$|cv$|escritos$|presentaciones$|vbiblioteca(?:\/\d+)?$)/;
const PRIVADAS = /^\/(?:panel(?:\/|$)|api\/privada\/)/;

// Lo que la CSP permite: solo recursos propios, sin scripts ni estilos en línea.
const CSP = [
	"default-src 'self'",
	"script-src 'self'",
	"style-src 'self'",
	"img-src 'self' data:",
	"font-src 'self'",
	"connect-src 'self'",
	"form-action 'self'",
	"frame-ancestors 'none'",
	"base-uri 'none'",
	"object-src 'none'",
].join('; ');

const cabecerasSeguridad = (h: Headers): void => {
	h.set('X-Content-Type-Options', 'nosniff');
	h.set('Referrer-Policy', 'same-origin');
	h.set('X-Frame-Options', 'DENY');
	h.set('Cross-Origin-Opener-Policy', 'same-origin');
	h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
	if (enProduccion) {
		h.set('Content-Security-Policy', CSP);
		h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
	}
};

/** La IP del visitante: detrás de Caddy, la que él informa; si no, la de la conexión. */
const ipDe = (request: Request, clientAddress: () => string): string => {
	if (process.env.HERMESFAR_DETRAS_DE_PROXY === '1') {
		const reenviada = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
		if (reenviada) return reenviada;
	}
	try { return clientAddress(); } catch { return 'desconocida'; }
};

const mismoOrigen = (request: Request, url: URL): boolean => {
	const origen = request.headers.get('origin');
	if (origen) return origen === url.origin || origenes.includes(origen);
	return request.headers.get('sec-fetch-site') === 'same-origin';
};

export const onRequest = defineMiddleware(async (ctx, next) => {
	const { request, url, locals, cookies } = ctx;
	const metodo = request.method;

	// 1. Redirecciones del sitio viejo.
	if (metodo === 'GET' || metodo === 'HEAD') {
		const ruta = decodeURIComponent(url.pathname);
		const destino = (db().prepare('SELECT hacia FROM redirecciones WHERE desde = ?').get(ruta) as { hacia: string } | undefined)?.hacia;
		if (destino) return new Response(null, { status: 301, headers: { Location: destino } });
	}

	// 2. La sesión.
	const activa = leerSesion(cookies.get(COOKIE_SESION)?.value);
	locals.usuario = activa?.usuario ?? null;
	locals.sesion = activa?.sesion ?? null;
	locals.ip = ipDe(request, () => ctx.clientAddress);
	locals.agente = request.headers.get('user-agent')?.slice(0, 300) || '';

	// 3. Lo que escribe viene del propio sitio.
	if (!['GET', 'HEAD', 'OPTIONS'].includes(metodo) && !mismoOrigen(request, url)) {
		return new Response('Pedido rechazado: no viene de este sitio.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
	}

	// 4. Lo privado pide haber entrado.
	if (PRIVADAS.test(url.pathname) && !locals.usuario) {
		if (url.pathname.startsWith('/api/')) return Response.json({ error: 'Tenés que entrar de nuevo.' }, { status: 401 });
		return ctx.redirect(`/ingresar?volver=${encodeURIComponent(url.pathname + url.search)}`, 303);
	}

	// 5. Las páginas públicas, de la caché.
	const cacheable = (metodo === 'GET' || metodo === 'HEAD') && !locals.usuario && PUBLICAS.test(url.pathname);
	const clave = url.pathname + url.search;
	if (cacheable) {
		const guardada = leerCache(clave);
		if (guardada) {
			const h = new Headers({ 'Content-Type': guardada.tipo, ETag: guardada.etag, 'Cache-Control': 'no-cache', 'X-Cache': 'HIT' });
			cabecerasSeguridad(h);
			if (request.headers.get('if-none-match') === guardada.etag) return new Response(null, { status: 304, headers: h });
			return new Response(metodo === 'HEAD' ? null : guardada.cuerpo, { headers: h });
		}
	}

	const respuesta = await next();

	if (cacheable && respuesta.status === 200 && (respuesta.headers.get('content-type') || '').startsWith('text/html')) {
		const cuerpo = await respuesta.text();
		const entrada = guardarCache(clave, cuerpo, respuesta.headers.get('content-type')!);
		const h = new Headers(respuesta.headers);
		h.set('ETag', entrada.etag);
		h.set('Cache-Control', 'no-cache');
		h.set('X-Cache', 'MISS');
		cabecerasSeguridad(h);
		return new Response(metodo === 'HEAD' ? null : cuerpo, { status: 200, headers: h });
	}

	// Las respuestas de quien entró (o de lo privado) no se guardan en ninguna caché.
	const sinCache = !!locals.usuario || PRIVADAS.test(url.pathname) || url.pathname.startsWith('/api/') || /^\/(ingresar|invitacion|salir)/.test(url.pathname);
	const ajustar = (h: Headers): void => {
		if (sinCache) h.set('Cache-Control', 'no-store');
		cabecerasSeguridad(h);
	};
	try { ajustar(respuesta.headers); } catch {
		// Algunas respuestas (redirecciones de Astro) tienen cabeceras inmutables: se copian.
		const h = new Headers(respuesta.headers);
		ajustar(h);
		return new Response(respuesta.body, { status: respuesta.status, statusText: respuesta.statusText, headers: h });
	}
	return respuesta;
});
