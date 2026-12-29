/**
 * Lo que pasa en cada pedido, en orden:
 * 1. Lo que escribe (POST y demás) tiene un tope de tamaño por ruta, mirado antes de leer el cuerpo.
 * 2. Las direcciones del sitio viejo redirigen a las nuevas (301).
 * 3. Se lee la sesión.
 * 4. Todo lo que escribe tiene que venir del propio sitio (cabecera Origin).
 * 5. El panel y la API privada piden haber entrado.
 * 6. Las páginas públicas se sirven de la caché en memoria (con ETag), si nadie entró.
 * 7. Toda respuesta lleva las cabeceras de seguridad.
 *
 * Con HERMESFAR_VBIBLIO_HOST, la vBiblioteca vive en su subdominio: ahí, «/» es la vBiblioteca y «/12» un libro (se
 * reescriben a /vbiblioteca y /vbiblioteca/12 sin cambiar la dirección), y lo demás redirige al sitio principal. En el
 * sitio principal, /vbiblioteca redirige al subdominio (301). El subdominio no tiene sesión: las cookies son
 * __Host- y valen solo en hermesf.ar.
 */

import { defineMiddleware } from 'astro:middleware';
import { claveDeCache, guardarCache, leerCache } from './lib/cache.ts';
import { enProduccion, erpHost, origenCanonico, origenes, vbiblioHost } from './lib/config.ts';
import { atenderInterno, atenderPuertaErp } from './lib/acceso/erp.ts';
import { DemasiadosDesafios } from './lib/acceso/desafios.ts';
import { claveIp, dentroDelRitmo } from './lib/ritmo.ts';
import { enlaceVbiblio } from './lib/enlaces.ts';
import { db } from './lib/db.ts';
import { podarRegistroSiToca } from './lib/acceso/registro.ts';
import { COOKIE_SESION, leerSesion } from './lib/acceso/sesiones.ts';

const PUBLICAS = /^\/(?:$|cv$|escritos$|presentaciones$|vbiblioteca(?:\/\d+)?$)/;
const VBIBLIOTECA = /^\/vbiblioteca(\/\d+)?$/;
/** En el subdominio de la vBiblioteca: la portada y un libro. Los archivos de /media/ (las tapas) pasan tal cual. */
const EN_SUBDOMINIO = /^\/(\d+)?$/;
const PRIVADAS = /^\/(?:panel(?:\/|$)|api\/privada\/)/;
/** Las rutas que reciben archivos (escritos, imágenes, foto, Excel): hasta 31 MB (30 del archivo y el resto del formulario). El resto: 256 KB. */
const SUBIDAS = /^\/panel\/(?:escritos(?:\/\d+)?|archivos|contenido|biblioteca\/importar)$/;
const TOPE_SUBIDAS = 31 * 1024 * 1024;
const TOPE_COMUN = 256 * 1024;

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

const texto = (estado: number, cuerpo: string): Response =>
	new Response(cuerpo, { status: estado, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

/**
 * La IP del visitante. Detrás de Caddy, la última entrada de X-Forwarded-For (la que agrega Caddy, que además descarta
 * la que traiga el visitante); si no, la de la conexión. Nunca la primera: esa la puede inventar cualquiera.
 */
const ipDe = (request: Request, clientAddress: () => string): string => {
	if (process.env.HERMESFAR_DETRAS_DE_PROXY === '1') {
		const reenviada = request.headers.get('x-forwarded-for')?.split(',').map((x) => x.trim()).filter(Boolean).at(-1);
		if (reenviada) return reenviada.slice(0, 64);
	}
	try { return clientAddress(); } catch { return 'desconocida'; }
};

const mismoOrigen = (request: Request, url: URL): boolean => {
	const origen = request.headers.get('origin');
	if (origen) return origen === url.origin || origenes.includes(origen);
	return request.headers.get('sec-fetch-site') === 'same-origin';
};

const decodificar = (ruta: string): string => {
	try { return decodeURIComponent(ruta); } catch { return ruta; }
};

/** Los métodos que usa el sitio; el resto (TRACE, PUT…) se corta antes de todo. */
const METODOS = new Set(['GET', 'HEAD', 'POST', 'OPTIONS']);
/** Las rutas de acceso que se usan sin sesión: con un ritmo por IP (agrupada por /64 en IPv6). */
const ACCESO_SIN_SESION = /^\/(?:api\/acceso\/|ingresar$|invitacion\/)/;

/** Las cabeceras de seguridad en cualquier respuesta (también las tempranas: redirecciones, 4xx de texto). */
const conCabeceras = (r: Response): Response => {
	try { cabecerasSeguridad(r.headers); return r; } catch {
		const h = new Headers(r.headers);
		cabecerasSeguridad(h);
		return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
	}
};

/** Las subidas grandes, de a una: el cuerpo se lee entero en memoria (y el sitio tiene un tope de 400 MB). */
let subidasEnCurso = 0;
const MAX_SUBIDAS = 1;

export const onRequest = defineMiddleware(async (ctx, next) => {
	if (!METODOS.has(ctx.request.method)) return conCabeceras(texto(405, 'Método no permitido.'));
	const esSubida = ctx.request.method === 'POST' && SUBIDAS.test(ctx.url.pathname);
	if (esSubida && subidasEnCurso >= MAX_SUBIDAS) return conCabeceras(texto(503, 'Hay otra subida en curso. Probá de nuevo en un momento.'));
	if (esSubida) subidasEnCurso++;
	try {
		return conCabeceras(await atender(ctx, next));
	} catch (e) {
		// Un cupo de desafíos lleno nunca es un 500: es «probá en unos minutos».
		if (e instanceof DemasiadosDesafios) return conCabeceras(texto(503, e.message));
		throw e;
	} finally {
		if (esSubida) subidasEnCurso--;
	}
});

const atender = async (ctx: Parameters<Parameters<typeof defineMiddleware>[0]>[0], next: Parameters<Parameters<typeof defineMiddleware>[0]>[1]): Promise<Response> => {
	const { request, url, locals, cookies } = ctx;
	const metodo = request.method;
	const escribe = !['GET', 'HEAD', 'OPTIONS'].includes(metodo);

	// 1. El tope de tamaño, antes de leer el cuerpo (el adaptador además corta en 31 MB).
	if (escribe) {
		const largo = request.headers.get('content-length');
		if (largo === null) return texto(411, 'Falta el largo del pedido.');
		if (Number(largo) > (SUBIDAS.test(url.pathname) ? TOPE_SUBIDAS : TOPE_COMUN)) return texto(413, 'El pedido es demasiado grande.');
	}

	// Se mira la cabecera Host (la que pasa Caddy) porque Astro, sin allowedDomains, arma url con localhost. Confiar en
	// ella acá no abre nada: solo elige qué vista se arma, y la caché guarda las del subdominio aparte.
	const host = (request.headers.get('host') || '').toLowerCase();

	// La puerta de ERP-H (src/lib/acceso/erp.ts): en erp.hermesf.ar, hermesf.ar atiende solo /hf-acceso/…, con sus
	// propias cabeceras de seguridad, sin la sesión de la web (su cookie no viaja a ese subdominio) y sin caché.
	if (erpHost && host === erpHost) {
		const r = atenderPuertaErp(request, url, ipDe(request, () => ctx.clientAddress));
		cabecerasSeguridad(r.headers);
		return r;
	}

	// Las consultas internas del bot de ERP-H (de quién es un chat; vincular uno): solo por 127.0.0.1, sin Caddy en el
	// medio (Caddy no atiende ese nombre), y con el secreto compartido. Fuera de eso, /hf-interno no existe.
	if (url.pathname.startsWith('/hf-interno/')) {
		const local = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host);
		const r = local ? await atenderInterno(request, url) : texto(404, 'No existe.');
		cabecerasSeguridad(r.headers);
		return r;
	}

	// La vBiblioteca en su subdominio (ver arriba). `ruta` es la ruta interna de la página que se va a armar.
	let ruta = url.pathname;
	let reescribir: string | undefined;
	const enVbiblio = !!vbiblioHost && host === vbiblioHost;
	locals.enVbiblio = enVbiblio;
	if (enVbiblio) {
		if (escribe) return texto(405, 'La vBiblioteca es de solo lectura.');
		const vieja = VBIBLIOTECA.exec(url.pathname);
		if (vieja) return new Response(null, { status: 301, headers: { Location: `${vieja[1] || '/'}${url.search}` } });
		const libro = EN_SUBDOMINIO.exec(url.pathname);
		if (libro) {
			ruta = `/vbiblioteca${libro[1] ? `/${libro[1]}` : ''}`;
			reescribir = ruta + url.search;
		} else if (!url.pathname.startsWith('/media/')) {
			return new Response(null, { status: 301, headers: { Location: `${origenCanonico}${url.pathname}${url.search}` } });
		}
	} else if (vbiblioHost && !escribe) {
		const vieja = VBIBLIOTECA.exec(url.pathname);
		if (vieja) return new Response(null, { status: 301, headers: { Location: enlaceVbiblio(`${vieja[1] || ''}${url.search}`) } });
	}

	// 2. Redirecciones del sitio viejo.
	if (!escribe) {
		const destino = (db().prepare('SELECT hacia FROM redirecciones WHERE desde = ?').get(decodificar(url.pathname)) as { hacia: string } | undefined)?.hacia;
		if (destino) return new Response(null, { status: 301, headers: { Location: destino } });
	}

	// 3. La sesión.
	// En el subdominio de la vBiblioteca no hay sesión (las cookies son de hermesf.ar), aunque llegue una.
	const activa = enVbiblio ? null : leerSesion(cookies.get(COOKIE_SESION)?.value);
	locals.usuario = activa?.usuario ?? null;
	locals.sesion = activa?.sesion ?? null;
	locals.ip = ipDe(request, () => ctx.clientAddress);
	locals.agente = request.headers.get('user-agent')?.slice(0, 300) || '';
	podarRegistroSiToca();

	// El ritmo de lo que se usa sin sesión (opciones de la llave, ingreso, invitaciones): 30 por minuto por IP.
	if (metodo === 'POST' && ACCESO_SIN_SESION.test(url.pathname) && !dentroDelRitmo(`acceso:${claveIp(locals.ip)}`, 30, 60_000)) {
		return texto(429, 'Demasiados pedidos seguidos. Esperá un minuto y probá de nuevo.');
	}

	// 4. Lo que escribe viene del propio sitio.
	if (escribe && !mismoOrigen(request, url)) return texto(403, 'Pedido rechazado: no viene de este sitio.');

	// 5. Lo privado pide haber entrado.
	if (PRIVADAS.test(url.pathname) && !locals.usuario) {
		if (url.pathname.startsWith('/api/')) return Response.json({ error: 'Tenés que entrar de nuevo.' }, { status: 401 });
		return ctx.redirect(`/ingresar?volver=${encodeURIComponent(url.pathname + url.search)}`, 303);
	}

	// 6. Las páginas públicas, de la caché. La clave solo lleva los parámetros que la página usa.
	const cacheable = (metodo === 'GET' || metodo === 'HEAD') && !locals.usuario && PUBLICAS.test(ruta);
	const clave = (enVbiblio ? 'viblio:' : '') + claveDeCache(new URL(ruta + url.search, url));
	if (cacheable) {
		const guardada = leerCache(clave);
		if (guardada) {
			const h = new Headers({ 'Content-Type': guardada.tipo, ETag: guardada.etag, 'Cache-Control': 'no-cache', 'X-Cache': 'HIT' });
			cabecerasSeguridad(h);
			if (request.headers.get('if-none-match') === guardada.etag) return new Response(null, { status: 304, headers: h });
			return new Response(metodo === 'HEAD' ? null : guardada.cuerpo, { headers: h });
		}
	}

	const respuesta = await (reescribir ? next(reescribir) : next());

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
	const sinCache = !!locals.usuario || PRIVADAS.test(url.pathname) || url.pathname.startsWith('/api/') || /^\/(ingresar|invitacion|salir|salud)/.test(url.pathname);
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
};
