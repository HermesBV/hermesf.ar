import type { APIRoute } from 'astro';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { terminarInvitacionConLlave } from '../../../../lib/acceso/flujos.ts';
import { abrirSesion, json, leerJson, origenDe } from '../../../../lib/acceso/web.ts';

/** Verifica la llave nueva, consume la invitación, crea la cuenta y abre la sesión. */
export const POST: APIRoute = async (ctx) => {
	const cuerpo = await leerJson(ctx.request);
	if (!cuerpo) return json({ error: 'Pedido mal formado.' }, 400);
	const r = await terminarInvitacionConLlave(cuerpo.desafio, cuerpo.respuesta as RegistrationResponseJSON, origenDe(ctx.locals));
	if (!r.ok) return json({ error: r.error }, 400);
	abrirSesion(ctx, r.valor);
	return json({ ir: '/panel?bienvenida=1' });
};
