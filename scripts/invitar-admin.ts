/**
 * Imprime un link de invitación de administrador que vence en 30 minutos. Es la única forma de crear la primera
 * cuenta (no hay contraseña de fábrica). Se corre en el servidor:
 *
 *   node scripts/invitar-admin.ts [nota]
 *
 * Con HERMESFAR_ORIGEN y HERMESFAR_DATOS del entorno (en el VPS, los de /etc/hermesfar/env).
 */

import { abrirBase, usarBase } from '../src/lib/db.ts';
import { DURACION_ARRANQUE, crearInvitacion, urlInvitacion } from '../src/lib/acceso/invitaciones.ts';
import { registrar } from '../src/lib/acceso/registro.ts';

usarBase(abrirBase());
const nota = process.argv.slice(2).join(' ') || 'Administrador (desde la consola del servidor)';
const inv = crearInvitacion('admin', nota, DURACION_ARRANQUE, null);
registrar({ evento: 'invitacion-creada', resultado: 'ok', origen: { ip: 'consola', agente: 'scripts/invitar-admin.ts' }, detalle: 'rol admin, desde la consola' });
console.log(`Link de administrador (vence en 30 minutos, sirve una vez):\n\n  ${urlInvitacion(inv.token)}\n`);
