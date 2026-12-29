/** El teléfono de Hermes no se publica (docs/directrices-hermes.md): ningún archivo del repo trae un celular. */

import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';

describe('el teléfono no se publica', () => {
	it('ningún archivo del repo tiene un celular de Argentina (+54 9 …)', () => {
		// git grep sale con 1 cuando no encuentra nada: eso es lo esperado.
		let salida = '';
		try {
			salida = execFileSync('git', ['grep', '-n', '-I', '-E', String.raw`\+54[ .-]?9[ .-]?[0-9]{2,4}[ .-]?[0-9]{3,4}[ .-]?[0-9]{4}`], { encoding: 'utf8' });
		} catch (e) {
			if ((e as { status?: number }).status !== 1) throw e;
		}
		expect(salida).toBe('');
	});
});
