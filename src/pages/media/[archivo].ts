import type { APIRoute } from 'astro';
import { servirMedia } from '../../lib/servir.ts';
import { puede } from '../../lib/acceso/web.ts';

// Quien edita el contenido ve también los archivos de las obras ocultas (src/lib/servir.ts).
export const GET: APIRoute = ({ request, params, locals }) => servirMedia(request, params.archivo, puede(locals.usuario ?? null, 'editarContenido'));
