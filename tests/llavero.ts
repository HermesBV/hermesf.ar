/**
 * Un autenticador de llaves de acceso en software, para las pruebas: crea credenciales ES256 (P-256) y firma
 * respuestas WebAuthn verdaderas, que el servidor verifica como las de un teléfono. Formato de atestación «none».
 */

import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

// --- CBOR mínimo (lo justo para la atestación) --------------------------------------------------------------

const cabecera = (tipo: number, n: number): Buffer => {
	if (n < 24) return Buffer.from([(tipo << 5) | n]);
	if (n < 256) return Buffer.from([(tipo << 5) | 24, n]);
	if (n < 65536) return Buffer.from([(tipo << 5) | 25, n >> 8, n & 255]);
	const b = Buffer.alloc(5); b[0] = (tipo << 5) | 26; b.writeUInt32BE(n, 1); return b;
};

type Cbor = number | string | Buffer | Map<number | string, Cbor>;

const cbor = (v: Cbor): Buffer => {
	if (typeof v === 'number') return v >= 0 ? cabecera(0, v) : cabecera(1, -1 - v);
	if (typeof v === 'string') { const b = Buffer.from(v, 'utf8'); return Buffer.concat([cabecera(3, b.length), b]); }
	if (Buffer.isBuffer(v)) return Buffer.concat([cabecera(2, v.length), v]);
	const partes = [cabecera(5, v.size)];
	for (const [k, x] of v) partes.push(cbor(k), cbor(x));
	return Buffer.concat(partes);
};

const b64 = (b: Buffer): string => b.toString('base64url');
const sha = (b: Buffer | string): Buffer => createHash('sha256').update(b).digest();

// --- El llavero ---------------------------------------------------------------------------------------------

export type Credencial = { id: Buffer; privada: KeyObject; contador: number; idUsuario: Buffer; rpId: string };

export class Llavero {
	credenciales: Credencial[] = [];
	constructor(public origen: string, public rpId: string) {}

	/** Responde a las opciones de registro (crear una llave). */
	crear(opciones: any, banderas = { verificacion: true }): any {
		const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
		const jwk = publicKey.export({ format: 'jwk' });
		const cose = cbor(new Map<number, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
		const id = randomBytes(32);
		const flags = 0x01 | (banderas.verificacion ? 0x04 : 0) | 0x40;
		const largo = Buffer.alloc(2); largo.writeUInt16BE(id.length);
		const authData = Buffer.concat([sha(opciones.rp?.id ?? this.rpId), Buffer.from([flags]), Buffer.alloc(4), Buffer.alloc(16), largo, id, cose]);
		const attestationObject = cbor(new Map<string, Cbor>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
		const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: opciones.challenge, origin: this.origen, crossOrigin: false }));
		this.credenciales.push({ id, privada: privateKey, contador: 0, idUsuario: Buffer.from(opciones.user.id, 'base64url'), rpId: opciones.rp?.id ?? this.rpId });
		return {
			id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
			response: { clientDataJSON: b64(clientDataJSON), attestationObject: b64(attestationObject), transports: ['internal'] },
		};
	}

	/** Responde a las opciones de ingreso con una credencial (la primera, si no se dice cuál). */
	firmar(opciones: any, cual?: Credencial, extra: { contador?: number; origen?: string } = {}): any {
		const c = cual ?? this.credenciales[0];
		c.contador = extra.contador ?? c.contador + 1;
		const contador = Buffer.alloc(4); contador.writeUInt32BE(c.contador);
		const authData = Buffer.concat([sha(c.rpId), Buffer.from([0x01 | 0x04]), contador]);
		const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: opciones.challenge, origin: extra.origen ?? this.origen, crossOrigin: false }));
		const firma = sign('sha256', Buffer.concat([authData, sha(clientDataJSON)]), c.privada);
		return {
			id: b64(c.id), rawId: b64(c.id), type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
			response: { clientDataJSON: b64(clientDataJSON), authenticatorData: b64(authData), signature: b64(firma), userHandle: b64(c.idUsuario) },
		};
	}
}
