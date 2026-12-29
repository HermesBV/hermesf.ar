/**
 * La puerta de ERP-H (erp.hermesf.ar): solo entra quien inició sesión en hermesf.ar con su llave y tiene el permiso
 * usarErp (el rol admin: Hermes).
 *
 * 1. erp.hermesf.ar sin sesión de ERP → Caddy pregunta a /hf-acceso/verificar → 302 a hermesf.ar/acceso/erp.
 * 2. hermesf.ar/acceso/erp (con la sesión de la web) crea un pase de un solo uso, que vence en 60 segundos, y manda a
 *    erp.hermesf.ar/hf-acceso/entrar?pase=….
 * 3. /hf-acceso/entrar (en el subdominio, atendido por hermesf.ar) consume el pase y crea una sesión de ERP atada a la
 *    sesión de la web, con su propia cookie (__Host-hf_erp), que solo existe en erp.hermesf.ar.
 * 4. Cada pedido a ERP-H pasa por /hf-acceso/verificar (forward_auth de Caddy): si la sesión de ERP y la de la web
 *    siguen valiendo, responde 200 con el usuario en X-HermesFar-Usuario, y Caddy se lo pasa a ERP-H junto con un
 *    secreto.
 *
 * La sesión de la web nunca sale de hermesf.ar. Salir de la web (o que venza) borra las sesiones de ERP en cascada.
 */

import { randomInt } from 'node:crypto';
import { enProduccion, erpBotSecreto, erpGruposSecreto, erpInterno, erpOrigen, origenCanonico } from '../config.ts';
import { ahora, db } from '../db.ts';
import { igualesSeguro, sha256, tokenAleatorio } from './cripto.ts';
import { encabezadoPermisos, permisosErp, type PermisosErp } from './permisos.ts';
import { claveIp, dentroDelRitmo } from '../ritmo.ts';
import { sesionPorHash } from './sesiones.ts';
import type { UsuarioActivo } from './tipos.ts';
import { puede } from './web.ts';

export const COOKIE_ERP = enProduccion ? '__Host-hf_erp' : 'hf_erp';
export const PASE_VALE = 60;
/** El encabezado con el usuario que Caddy copia de la respuesta de /hf-acceso/verificar y le pasa a ERP-H. */
export const ENCABEZADO_USUARIO = 'X-HermesFar-Usuario';
/** Y el de sus permisos en ERP-H (src/lib/acceso/permisos.ts), en base64url. ERP-H los cree solo junto con el secreto. */
export const ENCABEZADO_PERMISOS = 'X-HermesFar-Permisos';

/** Crea un pase de un solo uso para la sesión de la web. Devuelve el pase en claro (la base guarda su hash). */
export const crearPase = (sesionHash: string, usuarioId: number, ip: string): string => {
	const pase = tokenAleatorio(32);
	db().prepare('DELETE FROM pases_erp WHERE vence < ?').run(ahora());
	db().prepare('INSERT INTO pases_erp (hash, usuario_id, sesion_hash, vence, ip) VALUES (?, ?, ?, ?, ?)')
		.run(sha256(pase), usuarioId, sesionHash, new Date(Date.now() + PASE_VALE * 1000).toISOString(), claveIp(ip));
	return pase;
};

/**
 * Consume un pase (se borra al leerlo, aunque esté vencido) y, si valía y la sesión de la web sigue andando con el
 * permiso, crea la sesión de ERP. Devuelve el id que va en la cookie, o null.
 */
export const canjearPase = (pase: string | null, ip: string): { id: string; vence: Date } | null => {
	if (!pase || pase.length > 100) return null;
	const fila = db().prepare('DELETE FROM pases_erp WHERE hash = ? RETURNING usuario_id, sesion_hash, vence, ip').get(sha256(pase)) as
		{ usuario_id: number; sesion_hash: string; vence: string; ip: string | null } | undefined;
	if (!fila || new Date(fila.vence).getTime() < Date.now()) return null;
	// Se canjea desde la misma red que lo pidió (la misma IP, o la misma /64 en IPv6): un pase copiado no sirve en otro lado.
	if (fila.ip !== null && fila.ip !== claveIp(ip)) return null;
	const web = sesionPorHash(fila.sesion_hash);
	if (!web || web.usuario.id !== fila.usuario_id || !puede(web.usuario, 'usarErp')) return null;
	const id = tokenAleatorio(32);
	const vence = new Date(web.venceEn);
	db().prepare('INSERT INTO sesiones_erp (hash, usuario_id, sesion_hash, creada, vence) VALUES (?, ?, ?, ?, ?)')
		.run(sha256(id), fila.usuario_id, fila.sesion_hash, ahora(), vence.toISOString());
	return { id, vence };
};

/** La persona de una cookie de ERP, si la sesión de ERP y la de la web siguen valiendo y tiene el permiso. */
export const leerSesionErp = (idCookie: string | undefined): UsuarioActivo | null => {
	if (!idCookie || idCookie.length > 100) return null;
	const hash = sha256(idCookie);
	const fila = db().prepare('SELECT usuario_id, sesion_hash, vence FROM sesiones_erp WHERE hash = ?').get(hash) as
		{ usuario_id: number; sesion_hash: string; vence: string } | undefined;
	if (!fila) return null;
	const web = new Date(fila.vence).getTime() >= Date.now() ? sesionPorHash(fila.sesion_hash) : null;
	if (!web || web.usuario.id !== fila.usuario_id || !puede(web.usuario, 'usarErp')) {
		db().prepare('DELETE FROM sesiones_erp WHERE hash = ?').run(hash);
		return null;
	}
	return web.usuario;
};

/** Adónde volver dentro de ERP-H: una ruta propia («/…»), nunca otro sitio. */
export const rutaErp = (valor: string | null | undefined): string =>
	typeof valor === 'string' && valor.length <= 2000 && /^\/(?![/\\])[^\s\\]*$/.test(valor) ? valor : '/';

/**
 * La cookie de ERP-H. __Host-: solo erp.hermesf.ar, sin Domain, con Secure. Lax y no Strict: si Hermes llega desde un
 * link de otro sitio, la cadena de redirecciones empezó afuera y una cookie Strict no viajaría (quedaría en un bucle).
 * Lo que escribe lo cuida el control de origen.
 */
const cookieErp = (id: string, vence: Date): string =>
	`${COOKIE_ERP}=${id}; Path=/; Expires=${vence.toUTCString()}; HttpOnly; SameSite=Lax${enProduccion ? '; Secure' : ''}`;

const leerCookie = (cabecera: string | null, nombre: string): string | undefined => {
	for (const parte of (cabecera || '').split(';')) {
		const [k, ...v] = parte.trim().split('=');
		if (k === nombre) return v.join('=');
	}
	return undefined;
};

/** Lo que escribe en ERP-H tiene que venir de ERP-H mismo: hermesf.ar y viblio son el mismo sitio, pero otro origen. */
const mismoOrigenErp = (h: Headers): boolean => {
	const sitio = h.get('sec-fetch-site');
	if (sitio && sitio !== 'same-origin' && sitio !== 'none') return false;
	const origen = h.get('origin');
	return !origen || origen === erpOrigen;
};

const SIN_CACHE = { 'Cache-Control': 'no-store' };
const redirigir = (destino: string): Response => new Response(null, { status: 302, headers: { ...SIN_CACHE, Location: destino } });
const aLaWeb = (volver: string): Response => redirigir(`${origenCanonico}/acceso/erp?volver=${encodeURIComponent(volver)}`);

/**
 * Lo que atiende hermesf.ar en erp.hermesf.ar (Caddy le manda solo /hf-acceso/… y la verificación de forward_auth):
 * - /hf-acceso/verificar: 200 con el usuario si la sesión vale; si no, 302 a hermesf.ar (401 para la API de ERP-H).
 * - /hf-acceso/entrar: canjea el pase, pone la cookie de ERP y vuelve a la ruta pedida.
 */
export const atenderPuertaErp = (request: Request, url: URL, ip: string): Response => {
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Método no permitido.', { status: 405, headers: SIN_CACHE });

	if (url.pathname === '/hf-acceso/verificar') {
		// forward_auth manda el pedido original como GET, con su método y su ruta en estos encabezados.
		const metodo = (request.headers.get('x-forwarded-method') || 'GET').toUpperCase();
		const uri = rutaErp(request.headers.get('x-forwarded-uri'));
		const usuario = leerSesionErp(leerCookie(request.headers.get('cookie'), COOKIE_ERP));
		if (!usuario) {
			if (uri.startsWith('/api/')) return Response.json({ error: 'Tenés que entrar de nuevo.' }, { status: 401, headers: SIN_CACHE });
			return aLaWeb(uri);
		}
		if (!['GET', 'HEAD', 'OPTIONS'].includes(metodo) && !mismoOrigenErp(request.headers)) {
			return new Response('Pedido rechazado: no viene de ERP-H.', { status: 403, headers: SIN_CACHE });
		}
		return new Response(null, { status: 200, headers: { ...SIN_CACHE, [ENCABEZADO_USUARIO]: usuario.usuario, [ENCABEZADO_PERMISOS]: encabezadoPermisos(permisosErp(usuario)) } });
	}

	if (url.pathname === '/hf-acceso/entrar') {
		const volver = rutaErp(url.searchParams.get('volver'));
		const sesion = canjearPase(url.searchParams.get('pase'), ip);
		// Un pase vencido o usado: de vuelta a la web, que da otro (o pide la llave, si la sesión ya no vale).
		if (!sesion) return aLaWeb(volver);
		return new Response(null, { status: 302, headers: { ...SIN_CACHE, Location: volver, 'Set-Cookie': cookieErp(sesion.id, sesion.vence) } });
	}

	return new Response('No existe.', { status: 404, headers: SIN_CACHE });
};

// --- Telegram: el chat de cada persona -----------------------------------------------------------------------------

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const VINCULO_VALE = 10 * 60;

/** Un código para vincular el chat de Telegram de alguien con el bot de ERP-H: 8 letras, un solo uso, 10 minutos. */
export const crearCodigoTelegram = (usuarioId: number): string => {
	let codigo = '';
	for (let i = 0; i < 8; i++) codigo += ALFABETO[randomInt(ALFABETO.length)];
	db().prepare('DELETE FROM vinculos_telegram WHERE vence < ? OR usuario_id = ?').run(ahora(), usuarioId);
	db().prepare('INSERT INTO vinculos_telegram (hash, usuario_id, vence) VALUES (?, ?, ?)')
		.run(sha256(codigo), usuarioId, new Date(Date.now() + VINCULO_VALE * 1000).toISOString());
	return codigo;
};

export const desvincularTelegram = (usuarioId: number): void => {
	db().prepare('UPDATE usuarios SET telegram_chat = NULL WHERE id = ?').run(usuarioId);
};

export const chatDe = (usuarioId: number): string | null =>
	(db().prepare('SELECT telegram_chat AS c FROM usuarios WHERE id = ?').get(usuarioId) as { c: string | null } | undefined)?.c ?? null;

type FilaUsuario = { id: number; usuario: string; nombre: string; rol: UsuarioActivo['rol'] };

/** Lo que el bot puede saber de un chat: de quién es y qué puede. Solo si la persona sigue activa y tiene el bot. */
const paraElBot = (u: FilaUsuario | undefined): PermisosErp | null => {
	if (!u) return null;
	const usuario: UsuarioActivo = { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol };
	if (!puede(usuario, 'usarErp') || !puede(usuario, 'erp.bot')) return null;
	return permisosErp(usuario);
};

const json = (cuerpo: unknown, status = 200): Response => Response.json(cuerpo, { status, headers: SIN_CACHE });

/**
 * Las consultas internas del bot de ERP-H (src/middleware.ts las atiende solo por 127.0.0.1, con el secreto):
 * - GET /hf-interno/chat?id=…: de quién es ese chat y qué puede, o 404;
 * - POST /hf-interno/vincular {codigo, chat}: canjea un código del panel y le asigna el chat a esa persona.
 */
export const atenderInterno = async (request: Request, url: URL): Promise<Response> => {
	if (!erpBotSecreto || !igualesSeguro(request.headers.get('x-erph-bot') || '', erpBotSecreto)) return json({ error: 'No.' }, 403);
	if (url.pathname === '/hf-interno/chat' && request.method === 'GET') {
		const chat = (url.searchParams.get('id') || '').slice(0, 40);
		const u = db().prepare('SELECT id, usuario, nombre, rol FROM usuarios WHERE telegram_chat = ? AND activo = 1').get(chat) as FilaUsuario | undefined;
		const p = paraElBot(u);
		return p ? json(p) : json({ error: 'Ese chat no está vinculado.' }, 404);
	}
	if (url.pathname === '/hf-interno/vincular' && request.method === 'POST') {
		const datos = (await request.json().catch(() => ({}))) as { codigo?: unknown; chat?: unknown };
		const codigo = typeof datos.codigo === 'string' ? datos.codigo.trim().toUpperCase().slice(0, 20) : '';
		const chat = typeof datos.chat === 'string' || typeof datos.chat === 'number' ? String(datos.chat).slice(0, 40) : '';
		// Solo chats privados (un id positivo): en un grupo, cualquiera de sus miembros actuaría como esa persona.
		if (!codigo || !/^\d+$/.test(chat)) return json({ error: 'Solo se vincula un chat privado con el bot.' }, 400);
		if (!dentroDelRitmo('vincular-telegram', 30, 60_000)) return json({ error: 'Demasiados intentos. Esperá un minuto.' }, 429);
		const fila = db().prepare('DELETE FROM vinculos_telegram WHERE hash = ? RETURNING usuario_id, vence').get(sha256(codigo)) as { usuario_id: number; vence: string } | undefined;
		if (!fila || new Date(fila.vence).getTime() < Date.now()) return json({ error: 'Ese código no sirve.' }, 404);
		const u = db().prepare('SELECT id, usuario, nombre, rol FROM usuarios WHERE id = ? AND activo = 1').get(fila.usuario_id) as FilaUsuario | undefined;
		const p = paraElBot(u);
		if (!u || !p) return json({ error: 'Esa persona no puede usar el bot.' }, 403);
		db().transaction(() => {
			// Un chat es de una sola persona: si estaba vinculado a otra, deja de estarlo.
			db().prepare('UPDATE usuarios SET telegram_chat = NULL WHERE telegram_chat = ?').run(chat);
			db().prepare('UPDATE usuarios SET telegram_chat = ? WHERE id = ?').run(chat, u.id);
		})();
		return json(p);
	}
	return json({ error: 'No existe.' }, 404);
};

/** Los grupos de ERP-H (para las casillas del panel), preguntándole a ERP-H por adentro. null si no se pudo. */
export const gruposDeErp = async (): Promise<Array<{ id: string; name: string }> | null> => {
	if (!erpGruposSecreto) return null;
	try {
		const r = await fetch(`${erpInterno}/api/interno/grupos`, { headers: { 'X-ERPH-Grupos': erpGruposSecreto }, signal: AbortSignal.timeout(3000) });
		if (!r.ok) return null;
		const datos = (await r.json()) as { grupos?: Array<{ id: string; name: string }> };
		return Array.isArray(datos.grupos) ? datos.grupos.filter((g) => typeof g?.id === 'string' && typeof g?.name === 'string') : null;
	} catch {
		return null;
	}
};
