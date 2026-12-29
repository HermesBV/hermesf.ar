/**
 * hermesf.ar/acceso/erp: la entrada a ERP-H (src/lib/acceso/erp.ts). Con la sesión de la web y el permiso usarErp, da un
 * pase de un solo uso y manda a erp.hermesf.ar, que lo canjea por su propia sesión. Sin sesión, pide la llave y vuelve.
 */

import type { APIRoute } from 'astro';
import { erpHost, erpOrigen } from '../../lib/config.ts';
import { crearPase, rutaErp } from '../../lib/acceso/erp.ts';
import { puede } from '../../lib/acceso/web.ts';

export const GET: APIRoute = ({ locals, url }) => {
	if (!erpHost) return new Response('No existe.', { status: 404 });
	const volver = rutaErp(url.searchParams.get('volver'));
	const sinCache = { 'Cache-Control': 'no-store' };
	if (!locals.usuario || !locals.sesion) {
		const aca = `/acceso/erp?volver=${encodeURIComponent(volver)}`;
		return new Response(null, { status: 303, headers: { ...sinCache, Location: `/ingresar?volver=${encodeURIComponent(aca)}` } });
	}
	if (!puede(locals.usuario, 'usarErp')) return new Response('No tenés acceso a ERP-H.', { status: 403, headers: sinCache });
	const pase = crearPase(locals.sesion.hash, locals.usuario.id, locals.ip);
	return new Response(null, { status: 303, headers: { ...sinCache, Location: `${erpOrigen}/hf-acceso/entrar?pase=${pase}&volver=${encodeURIComponent(volver)}` } });
};
