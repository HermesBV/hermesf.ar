import type { APIRoute } from 'astro';
import { empezarIngresoConLlave } from '../../../../lib/acceso/flujos.ts';
import { json } from '../../../../lib/acceso/web.ts';

/** Las opciones para entrar con una llave de acceso (sin usuario: credenciales descubribles). */
export const POST: APIRoute = async () => json(await empezarIngresoConLlave());
