import type { APIRoute } from 'astro';
import { servirMedia } from '../../lib/servir.ts';

export const GET: APIRoute = ({ request, params }) => servirMedia(request, params.archivo);
