import type { APIRoute } from 'astro';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { ingresarConLlave } from '../../../../lib/acceso/flujos.ts';
import { abrirSesion, json, leerJson, origenDe, volverSeguro } from '../../../../lib/acceso/web.ts';

/** Verifica la llave y abre la sesión. */
export const POST: APIRoute = async (ctx) => {
	const cuerpo = await leerJson(ctx.request);
	if (!cuerpo) return json({ error: 'Pedido mal formado.' }, 400);
	const r = await ingresarConLlave(cuerpo.respuesta as AuthenticationResponseJSON, cuerpo.desafio, origenDe(ctx.locals));
	if (!r.ok) return json({ error: r.error }, 401);
	abrirSesion(ctx, r.valor);
	return json({ ir: volverSeguro(cuerpo.volver) });
};
