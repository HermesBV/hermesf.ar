import type { APIRoute } from 'astro';
import { json, leerJson, noPermitido, puede, tokenValido } from '../../../lib/acceso/web.ts';
import { MAX_MARKDOWN } from '../../../lib/edicion.ts';
import { markdown } from '../../../lib/markdown.ts';

/** La vista previa del editor: el mismo Markdown saneado que se publica. Solo para quien edita el contenido. */
export const POST: APIRoute = async (ctx) => {
	if (!puede(ctx.locals.usuario, 'editarContenido') || !tokenValido(ctx.locals.sesion, ctx.request.headers.get('x-token'))) return noPermitido();
	const cuerpo = await leerJson(ctx.request, MAX_MARKDOWN * 4 + 100);
	if (!cuerpo || typeof cuerpo.markdown !== 'string') return json({ error: 'Pedido mal formado.' }, 400);
	return json({ html: markdown(cuerpo.markdown.slice(0, MAX_MARKDOWN)) });
};
