import type { APIRoute } from 'astro';
import { DemasiadosDesafios } from '../../../../lib/acceso/desafios.ts';
import { empezarIngresoConLlave } from '../../../../lib/acceso/flujos.ts';
import { json } from '../../../../lib/acceso/web.ts';
import { claveIp } from '../../../../lib/ritmo.ts';

/** Las opciones para entrar con una llave de acceso (sin usuario: credenciales descubribles). */
export const POST: APIRoute = async ({ locals }) => {
	try {
		return json(await empezarIngresoConLlave(claveIp(locals.ip)));
	} catch (e) {
		if (e instanceof DemasiadosDesafios) return json({ error: e.message }, 503);
		throw e;
	}
};
