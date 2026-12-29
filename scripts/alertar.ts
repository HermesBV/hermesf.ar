/**
 * Manda una alerta por los canales configurados (src/lib/alertas.ts). La usa systemd cuando una unidad falla
 * (hermesfar-alerta@.service), y sirve para probar los canales:
 *
 *   node scripts/alertar.ts --probar
 *   node scripts/alertar.ts error "El servicio hermesfar.service falló" "journalctl -u hermesfar -n 50"
 */

import { avisar, canalesConfigurados, type Nivel } from '../src/lib/alertas.ts';

const [primero, asunto, detalle] = process.argv.slice(2);

if (primero === '--probar') {
	const canales = canalesConfigurados();
	if (!canales.length) {
		console.log('No hay ningún canal elegido (HERMESFAR_ALERTAS está vacío): las alertas quedan solo en el registro. Para elegir uno: docs/alertas.md.');
		process.exit(0);
	}
	const r = await avisar({ nivel: 'info', prueba: true, asunto: 'Prueba de alertas', detalle: 'Si te llegó esto, el canal está bien configurado. No falló nada.', clave: `prueba-${Date.now()}` });
	console.log(`Enviada por: ${r.enviadas.join(', ') || 'ninguno'}${r.fallos.length ? ` · fallaron: ${r.fallos.join(', ')}` : ''}`);
	process.exit(r.fallos.length ? 1 : 0);
}

if (!['info', 'aviso', 'error'].includes(primero) || !asunto) {
	console.error('Uso: node scripts/alertar.ts (info|aviso|error) "<asunto>" ["<detalle>"]  ·  node scripts/alertar.ts --probar');
	process.exit(2);
}
const r = await avisar({ nivel: primero as Nivel, asunto, detalle });
console.log(`Enviada por: ${r.enviadas.join(', ') || 'ninguno'}${r.omitida ? ` (omitida: ${r.omitida})` : ''}`);
