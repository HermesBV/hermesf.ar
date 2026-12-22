import type { APIRoute } from 'astro';
import { registrar } from '../lib/acceso/registro.ts';
import { cerrarSesion } from '../lib/acceso/sesiones.ts';
import { borrarCookie, origenDe, tokenValido } from '../lib/acceso/web.ts';

/** Cierra la sesión. Solo por POST, con el token del formulario. */
export const POST: APIRoute = async (ctx) => {
	const { locals } = ctx;
	const f = await ctx.request.formData().catch(() => null);
	if (locals.sesion && tokenValido(locals.sesion, f?.get('_token') ?? null)) {
		cerrarSesion(locals.sesion.hash);
		registrar({ evento: 'salida', resultado: 'ok', origen: origenDe(locals), usuarioId: locals.usuario?.id });
	}
	borrarCookie(ctx.cookies);
	return ctx.redirect('/', 303);
};
