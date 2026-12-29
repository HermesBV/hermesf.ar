/**
 * La vigilancia del respaldo en la nube (scripts/vigilar.ts, punto 7): corre el script de verdad, con una base y una
 * carpeta propias por prueba, el canal falso de alertas (un archivo) y el estado que deja deploy/nube.sh.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const raiz = mkdtempSync(join(tmpdir(), 'hermesfar-vigilar-'));
afterAll(() => rmSync(raiz, { recursive: true, force: true }));

type Alerta = { nivel: string; asunto: string; clave: string };

/** Un escenario: su carpeta de datos, su archivo de alertas y, si se pide, el estado de la nube. */
const escenario = (nombre: string) => {
	const dir = join(raiz, nombre);
	mkdirSync(join(dir, 'datos'), { recursive: true });
	const alertas = join(dir, 'alertas.jsonl');
	const estado = join(dir, 'estado');
	const env = {
		...process.env,
		HERMESFAR_DATOS: join(dir, 'datos'),
		HERMESFAR_RESPALDOS: join(dir, 'no-existe'),
		HERMESFAR_SALUD_URL: 'http://127.0.0.1:9/salud',
		HERMESFAR_NUBE_ESTADO: estado,
		HERMESFAR_ALERTAS: 'archivo',
		HERMESFAR_ALERTAS_ARCHIVO: alertas,
		HERMESFAR_ALERTAS_SILENCIO: '0',
	};
	return {
		nube: (e: string, haceDias: number) => writeFileSync(estado, JSON.stringify({ estado: e, cuando: new Date(Date.now() - haceDias * 86_400_000).toISOString() })),
		vigilar: (extra: Record<string, string> = {}): Alerta[] => {
			if (existsSync(alertas)) rmSync(alertas);
			const r = spawnSync(process.execPath, ['scripts/vigilar.ts'], { env: { ...env, ...extra }, encoding: 'utf8' });
			expect(r.status, r.stderr).toBe(0);
			return existsSync(alertas) ? readFileSync(alertas, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Alerta).filter((a) => a.clave.startsWith('nube')) : [];
		},
		/** Corre el reloj de un aviso hacia atrás (como si se hubiera mandado hace unos días). */
		atrasar: (clave: string, dias: number) => {
			const b = new Database(join(dir, 'datos', 'hermesfar.db'));
			b.prepare('UPDATE vigilancia SET cuando = ? WHERE clave = ?').run(new Date(Date.now() - dias * 86_400_000).toISOString(), clave);
			b.close();
		},
	};
};

describe('la vigilancia del respaldo en la nube', () => {
	it('también mira las nubes de HERMESFAR_NUBE_OTROS (ERP-H), con sus propias claves', () => {
		const e = escenario('otros');
		e.nube('ok', 0);
		const estadoErp = join(raiz, 'otros', 'estado-erph');
		writeFileSync(estadoErp, JSON.stringify({ estado: 'ok', cuando: new Date(Date.now() - 5 * 86_400_000).toISOString() }));
		const alertas = e.vigilar({ HERMESFAR_NUBE_OTROS: `ERP-H=${estadoErp}` });
		expect(alertas).toHaveLength(1);
		expect(alertas[0]).toMatchObject({ nivel: 'error', clave: 'nube-erph-vieja' });
		expect(alertas[0].asunto).toBe('El respaldo en la nube de ERP-H no sube hace más de 3 días');
	});

	it('sin configurar: un aviso (no un error), y no se repite hasta la semana siguiente', () => {
		const e = escenario('sin-configurar');
		e.nube('sin-configurar', 0);
		const primera = e.vigilar();
		expect(primera).toHaveLength(1);
		expect(primera[0]).toMatchObject({ nivel: 'aviso', clave: 'nube-sin-configurar' });
		expect(e.vigilar()).toEqual([]);
		e.atrasar('nube-sin-configurar-avisado', 6);
		expect(e.vigilar()).toEqual([]);
		e.atrasar('nube-sin-configurar-avisado', 8);
		expect(e.vigilar()).toHaveLength(1);
	});

	it('sin el archivo de estado (la nube nunca corrió) cuenta como sin configurar', () => {
		const e = escenario('sin-archivo');
		expect(e.vigilar()[0]).toMatchObject({ nivel: 'aviso', clave: 'nube-sin-configurar' });
	});

	it('configurada y al día: nada', () => {
		const e = escenario('al-dia');
		e.nube('ok', 1);
		expect(e.vigilar()).toEqual([]);
		e.nube('ok', 2.9);
		expect(e.vigilar()).toEqual([]);
	});

	it('configurada y sin subir hace más de 3 días: un error, repetido una vez por día mientras siga así', () => {
		const e = escenario('vieja');
		e.nube('ok', 4);
		const primera = e.vigilar();
		expect(primera).toHaveLength(1);
		expect(primera[0]).toMatchObject({ nivel: 'error', clave: 'nube-vieja' });
		expect(primera[0].asunto).toContain('más de 3 días');
		expect(e.vigilar()).toEqual([]);
		e.atrasar('nube-vieja-avisado', 1.1);
		expect(e.vigilar()).toHaveLength(1);
		// Vuelve a subir: no avisa más, y tampoco el aviso de «sin configurar».
		e.nube('ok', 0);
		e.atrasar('nube-vieja-avisado', 2);
		expect(e.vigilar()).toEqual([]);
	});
});
