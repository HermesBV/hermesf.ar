/**
 * Un límite de ritmo en memoria (un solo proceso): cuántos pedidos por clave en una ventana. Para las rutas que no piden
 * sesión. Las claves de IP se agrupan: en IPv6, por /64 (una sola conexión suele tener la red entera).
 */

const ventanas = new Map<string, number[]>();
let ultimaLimpieza = Date.now();

/** La IP como clave: IPv4 tal cual; IPv6, sus primeros 64 bits. */
export const claveIp = (ip: string): string => {
	const limpia = (ip || '').trim().toLowerCase().replace(/^::ffff:/, '');
	if (!limpia.includes(':')) return limpia.slice(0, 64) || 'desconocida';
	const [izq, der = ''] = limpia.split('::');
	const a = izq ? izq.split(':') : [];
	const b = limpia.includes('::') ? (der ? der.split(':') : []) : [];
	const grupos = limpia.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
	return `${grupos.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
};

/** Anota un pedido para `clave`. Devuelve false si ya hubo `maximo` en los últimos `ventanaMs`. */
export const dentroDelRitmo = (clave: string, maximo: number, ventanaMs: number): boolean => {
	const ahora = Date.now();
	if (ahora - ultimaLimpieza > 60_000) {
		for (const [k, v] of ventanas) if (!v.length || v[v.length - 1] < ahora - 3_600_000) ventanas.delete(k);
		ultimaLimpieza = ahora;
	}
	const lista = (ventanas.get(clave) || []).filter((t) => t > ahora - ventanaMs);
	if (lista.length >= maximo) { ventanas.set(clave, lista); return false; }
	lista.push(ahora);
	ventanas.set(clave, lista);
	return true;
};
