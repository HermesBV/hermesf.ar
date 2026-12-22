import type { APIRoute } from 'astro';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { empezarAltaDeLlave, terminarAltaDeLlave } from '../../../../lib/acceso/flujos.ts';
import { reautenticadaHacePoco } from '../../../../lib/acceso/sesiones.ts';
import { json, leerJson, origenDe, tokenValido } from '../../../../lib/acceso/web.ts';

/**
 * Agregar otra llave a la cuenta. Sin `respuesta`, devuelve las opciones; con ella, la verifica y la guarda.
 * Pide el token de formularios en la cabecera X-Token y haber confirmado la identidad hace poco: si no, quien tuviera la
 * sesión abierta podría sumar su llave y con ella pasar cualquier otra reautenticación.
 */
export const POST: APIRoute = async (ctx) => {
	if (!tokenValido(ctx.locals.sesion, ctx.request.headers.get('x-token'))) return json({ error: 'Recargá la página y probá de nuevo.' }, 403);
	if (!reautenticadaHacePoco(ctx.locals.sesion)) {
		return json({ error: 'Primero confirmá que sos vos.', reautenticar: '/panel/reautenticar?volver=%2Fpanel%2Fseguridad' }, 403);
	}
	const cuerpo = await leerJson(ctx.request);
	if (!cuerpo) return json({ error: 'Pedido mal formado.' }, 400);
	const u = ctx.locals.usuario!;
	if (!cuerpo.respuesta) return json(await empezarAltaDeLlave(u));
	const r = await terminarAltaDeLlave(u, cuerpo.desafio, cuerpo.respuesta as RegistrationResponseJSON, cuerpo.nombre, origenDe(ctx.locals));
	return r.ok ? json({ nombre: r.valor }) : json({ error: r.error }, 400);
};
