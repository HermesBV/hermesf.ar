import type { APIRoute } from 'astro';
import { DemasiadosDesafios } from '../../../../lib/acceso/desafios.ts';
import { empezarInvitacionConLlave } from '../../../../lib/acceso/flujos.ts';
import { json, leerJson, origenDe } from '../../../../lib/acceso/web.ts';

/** Las opciones para crear la llave de quien acepta una invitación. La cuenta se crea recién al verificarla. */
export const POST: APIRoute = async (ctx) => {
	const cuerpo = await leerJson(ctx.request);
	if (!cuerpo) return json({ error: 'Pedido mal formado.' }, 400);
	try {
		const r = await empezarInvitacionConLlave(cuerpo.token, cuerpo.nombre, origenDe(ctx.locals));
		return r.ok ? json(r.valor) : json({ error: r.error }, 400);
	} catch (e) {
		if (e instanceof DemasiadosDesafios) return json({ error: e.message }, 503);
		throw e;
	}
};
