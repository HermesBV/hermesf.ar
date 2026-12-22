import type { APIRoute } from 'astro';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { empezarReautenticacion, reautenticarConLlave } from '../../../../lib/acceso/flujos.ts';
import { marcarReautenticada } from '../../../../lib/acceso/sesiones.ts';
import { json, leerJson, origenDe, tokenValido, volverSeguro } from '../../../../lib/acceso/web.ts';

/** Volver a usar la llave antes de algo delicado. Sin `respuesta`, las opciones; con ella, la verificación. */
export const POST: APIRoute = async (ctx) => {
	if (!tokenValido(ctx.locals.sesion, ctx.request.headers.get('x-token'))) return json({ error: 'Recargá la página y probá de nuevo.' }, 403);
	const cuerpo = await leerJson(ctx.request);
	if (!cuerpo) return json({ error: 'Pedido mal formado.' }, 400);
	const u = ctx.locals.usuario!;
	if (!cuerpo.respuesta) return json(await empezarReautenticacion(u));
	const r = await reautenticarConLlave(u, cuerpo.respuesta as AuthenticationResponseJSON, cuerpo.desafio, origenDe(ctx.locals));
	if (!r.ok) return json({ error: r.error }, 401);
	marcarReautenticada(ctx.locals.sesion!.hash);
	return json({ ir: volverSeguro(cuerpo.volver) });
};
