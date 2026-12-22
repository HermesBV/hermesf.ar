import type { APIRoute } from 'astro';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { empezarAltaDeLlave, terminarAltaDeLlave } from '../../../../lib/acceso/flujos.ts';
import { json, leerJson, origenDe, tokenValido } from '../../../../lib/acceso/web.ts';

/**
 * Agregar otra llave a la cuenta. Sin `respuesta`, devuelve las opciones; con ella, la verifica y la guarda.
 * Pide el token de formularios en la cabecera X-Token (el middleware ya exigió la sesión y el origen).
 */
export const POST: APIRoute = async (ctx) => {
	if (!tokenValido(ctx.locals.sesion, ctx.request.headers.get('x-token'))) return json({ error: 'Recargá la página y probá de nuevo.' }, 403);
	const cuerpo = await leerJson(ctx.request);
	if (!cuerpo) return json({ error: 'Pedido mal formado.' }, 400);
	const u = ctx.locals.usuario!;
	if (!cuerpo.respuesta) return json(await empezarAltaDeLlave(u));
	const r = await terminarAltaDeLlave(u, cuerpo.desafio, cuerpo.respuesta as RegistrationResponseJSON, cuerpo.nombre, origenDe(ctx.locals));
	return r.ok ? json({ nombre: r.valor }) : json({ error: r.error }, 400);
};
