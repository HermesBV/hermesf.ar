import { defineConfig } from 'vitest/config';
import { mkdtempSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Las pruebas nunca tocan datos/: usan una carpeta temporal, bases en memoria y una clave de cifrado de prueba.
const datos = mkdtempSync(join(tmpdir(), 'hermesfar-pruebas-'));

export default defineConfig({
	test: {
		include: ['tests/**/*.test.ts'],
		env: {
			HERMESFAR_DATOS: datos,
			HERMESFAR_ORIGEN: 'http://localhost:4399',
			HERMESFAR_CLAVE: randomBytes(32).toString('base64'),
			NODE_ENV: 'test',
		},
		pool: 'forks',
		maxWorkers: 2,
		testTimeout: 20000,
	},
});
