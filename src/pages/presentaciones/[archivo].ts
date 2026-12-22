import type { APIRoute } from 'astro';
import { servirObra } from '../../lib/servir.ts';

export const GET: APIRoute = ({ request, params }) => servirObra(request, params.archivo, 'presentaciones');
