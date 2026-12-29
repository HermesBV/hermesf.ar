/** Lo que comparten las páginas y la API de acceso: la cookie, el origen del pedido, los formularios y los permisos. */

import { SOLO_ADMIN, tienePermiso } from './permisos.ts';
import type { AstroCookies } from 'astro';
import { enProduccion } from '../config.ts';
import { igualesSeguro } from './cripto.ts';
import { COOKIE_SESION, crearSesion, opcionesCookie, reautenticadaHacePoco } from './sesiones.ts';
import type { Origen, Rol, SesionActiva, UsuarioActivo } from './tipos.ts';

type Contexto = { locals: App.Locals; cookies: AstroCookies; url: URL };

export const origenDe = (locals: App.Locals): Origen => ({ ip: locals.ip, agente: locals.agente });

/** Abre una sesión y deja la cookie. */
export const abrirSesion = (ctx: Contexto, usuario: UsuarioActivo): void => {
	const { id, vence } = crearSesion(usuario.id, origenDe(ctx.locals));
	ctx.cookies.set(COOKIE_SESION, id, opcionesCookie(vence));
};

/** Borra la cookie con los mismos atributos con que se creó (un `__Host-` sin `Secure` el navegador lo ignora). */
export const borrarCookie = (cookies: AstroCookies): void => {
	const { httpOnly, secure, sameSite, path } = opcionesCookie(new Date(0));
	cookies.delete(COOKIE_SESION, { httpOnly, secure, sameSite, path });
};

/** A dónde volver después de entrar: solo una ruta de este sitio. */
export const volverSeguro = (valor: unknown, porOmision = '/panel'): string =>
	typeof valor === 'string' && /^\/(?![/\\])[\w\-./?=&%]*$/.test(valor) && !valor.startsWith('/api/') ? valor : porOmision;

/** El token de los formularios del panel (además de la comprobación de origen del middleware). */
export const tokenValido = (sesion: SesionActiva | null, recibido: FormDataEntryValue | string | null): boolean =>
	!!sesion && typeof recibido === 'string' && igualesSeguro(recibido, sesion.tokenFormularios);

export const esAdmin = (u: UsuarioActivo | null): boolean => u?.rol === 'admin';

/**
 * Lo que se puede hacer, por casilla (src/lib/acceso/permisos.ts). Se consulta en el servidor, en cada página y cada
 * acción. El admin puede todo; el resto, lo que Hermes le marcó en Personas. Personas y el registro, solo el admin.
 */
export const PERMISOS = {
	verPrestamos: 'Préstamos',
	editarLibros: 'Biblioteca',
	importarExcel: 'Importar el Excel',
	editarContenido: 'Contenido y escritos',
	gestionarPersonas: 'Personas (solo el admin)',
	verRegistro: 'El registro de accesos (solo el admin)',
	/** Entrar a ERP-H (erp.hermesf.ar). */
	usarErp: 'Entrar a ERP-H',
	/** Usar el bot de Telegram de ERP-H (y vincular su chat). */
	'erp.bot': 'Usar el bot de Telegram',
} as const;

export const puede = (u: UsuarioActivo | null, accion: keyof typeof PERMISOS): boolean =>
	!!u && (u.rol === 'admin' || (!SOLO_ADMIN.has(accion) && tienePermiso(u.id, accion)));

/** Si hace falta reautenticarse para algo delicado, la dirección a la que mandar; si no, null. */
export const pideReautenticacion = (ctx: Contexto, volver: string): string | null =>
	reautenticadaHacePoco(ctx.locals.sesion) ? null : `/panel/reautenticar?volver=${encodeURIComponent(volverSeguro(volver))}`;

/**
 * Abre el formulario de una acción del panel: exige el token de la sesión y el permiso. Devuelve el formulario, o la
 * respuesta 403 que hay que devolver. El origen ya lo comprobó el middleware.
 */
export const formularioPanel = async (ctx: Contexto & { request: Request }, permiso?: keyof typeof PERMISOS): Promise<FormData | Response> => {
	if (permiso && !puede(ctx.locals.usuario, permiso)) return noPermitido();
	const f = await ctx.request.formData().catch(() => null);
	if (!f || !tokenValido(ctx.locals.sesion, f.get('_token'))) return noPermitido();
	return f;
};

/**
 * El aviso de «listo» del panel viaja en una cookie de un solo uso que pone el servidor, no en la dirección: un link con
 * `?aviso=…` armado por otro no puede mostrar un mensaje falso con cara de oficial.
 */
export const COOKIE_AVISO = enProduccion ? '__Host-hf_aviso' : 'hf_aviso';
const opcionesAviso = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: enProduccion };

/** Después de una acción que salió bien, volver a la página por GET (así recargar no la repite), con el aviso. */
export const despuesDe = (ruta: string, aviso: string): Response =>
	new Response(null, {
		status: 303,
		headers: {
			Location: ruta,
			'Set-Cookie': `${COOKIE_AVISO}=${encodeURIComponent(aviso.slice(0, 300))}; Path=/; Max-Age=60; HttpOnly; SameSite=Strict${enProduccion ? '; Secure' : ''}`,
			'Cache-Control': 'no-store',
		},
	});

/** Lee el aviso pendiente y lo borra. */
export const tomarAviso = (cookies: AstroCookies): string | null => {
	const aviso = cookies.get(COOKIE_AVISO)?.value ?? null;
	if (aviso !== null) cookies.delete(COOKIE_AVISO, opcionesAviso);
	return aviso;
};

export const noPermitido = (): Response =>
	new Response('No tenés permiso para esto.', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

/** Lee el cuerpo JSON de la API, con un tope de tamaño. */
export const leerJson = async (request: Request, maximo = 20000): Promise<Record<string, unknown> | null> => {
	try {
		const texto = await request.text();
		if (texto.length > maximo) return null;
		const v = JSON.parse(texto);
		return v && typeof v === 'object' ? v : null;
	} catch {
		return null;
	}
};

export const json = (cuerpo: unknown, estado = 200): Response =>
	new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
