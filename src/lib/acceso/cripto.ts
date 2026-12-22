import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { claveCifrado } from '../config.ts';

/** Un secreto aleatorio en base64url (32 bytes = 256 bits por omisión). */
export const tokenAleatorio = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const sha256 = (texto: string): string => createHash('sha256').update(texto).digest('hex');

/** Un HMAC con la clave del sitio: para guardar los códigos de recuperación sin poder probarlos fuera del servidor. */
export const hmac = (texto: string): string => createHmac('sha256', claveCifrado()).update(texto).digest('hex');

export const igualesSeguro = (a: string, b: string): boolean => {
	const ba = Buffer.from(a);
	const bb = Buffer.from(b);
	return ba.length === bb.length && timingSafeEqual(ba, bb);
};

/** AES-256-GCM con la clave del sitio. Salida: iv.tag.cifrado, en base64url. */
export const cifrar = (texto: string): string => {
	const iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', claveCifrado(), iv);
	const cifrado = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
	return [iv, c.getAuthTag(), cifrado].map((b) => b.toString('base64url')).join('.');
};

export const descifrar = (paquete: string): string => {
	const [iv, tag, cifrado] = paquete.split('.').map((p) => Buffer.from(p, 'base64url'));
	const d = createDecipheriv('aes-256-gcm', claveCifrado(), iv);
	d.setAuthTag(tag);
	return Buffer.concat([d.update(cifrado), d.final()]).toString('utf8');
};
