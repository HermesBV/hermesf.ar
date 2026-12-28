/**
 * deploy/nube.sh: el respaldo cifrado fuera del VPS, con restic y rclone, contra un remoto falso de rclone (una carpeta
 * local en lugar de Google Drive). Necesita restic y rclone: si no están (en el PATH o en HERMESFAR_PRUEBA_BIN), se
 * saltea.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';

const SCRIPT = resolve('deploy/nube.sh');
const PATH = [process.env.HERMESFAR_PRUEBA_BIN, process.env.PATH].filter(Boolean).join(':');
const hay = (programa: string): boolean => spawnSync(programa, ['version'], { env: { ...process.env, PATH } }).status === 0;
const disponible = hay('restic') && hay('rclone');

const raiz = mkdtempSync(join(tmpdir(), 'hermesfar-nube-'));
const origen = join(raiz, 'backups/hermesfar');
const drive = join(raiz, 'drive');
const entorno = {
	...process.env,
	PATH,
	HOME: raiz,
	XDG_CACHE_HOME: join(raiz, 'cache'),
	RESTIC_CACHE_DIR: join(raiz, 'cache/restic'),
	RCLONE_CONFIG: join(raiz, 'rclone.conf'),
	RESTIC_PASSWORD_FILE: join(raiz, 'clave'),
	HERMESFAR_NUBE_REPO: `rclone:falso:${drive}/respaldos/hermesf.ar`,
	HERMESFAR_NUBE_ORIGEN: origen,
	HERMESFAR_NUBE_ESTADO: join(raiz, 'estado/estado'),
};
const estado = (): { estado: string; cuando: string } => JSON.parse(readFileSync(entorno.HERMESFAR_NUBE_ESTADO, 'utf8'));

const correr = (args: string[], extra: Record<string, string> = {}) =>
	spawnSync('bash', [SCRIPT, ...args], { env: { ...entorno, ...extra }, encoding: 'utf8' });

/** Un respaldo local como los de scripts/respaldo.ts: la base con un libro y un archivo de media/. */
const respaldoLocal = (marca: string, titulo: string): void => {
	const carpeta = join(origen, `hermesfar-${marca}`);
	mkdirSync(join(carpeta, 'media'), { recursive: true });
	const b = new Database(join(carpeta, 'hermesfar.db'));
	b.exec('CREATE TABLE libros (titulo TEXT)');
	b.prepare('INSERT INTO libros VALUES (?)').run(titulo);
	b.close();
	writeFileSync(join(carpeta, 'media', 'abc.txt'), `TextoSecretoDeLaMedia ${titulo}`);
};

const todosLosArchivos = (carpeta: string): string[] =>
	readdirSync(carpeta, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

beforeAll(() => {
	writeFileSync(entorno.RCLONE_CONFIG, '[falso]\ntype = local\n');
	writeFileSync(entorno.RESTIC_PASSWORD_FILE, 'una-contraseña-de-prueba-larga\n', { mode: 0o600 });
});
afterAll(() => rmSync(raiz, { recursive: true, force: true }));

describe('deploy/nube.sh', () => {
	it('sin configurar no sube nada y sale bien', () => {
		const r = correr([], { HERMESFAR_NUBE_REPO: '' });
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('no está configurada');
		// Deja el estado para la vigilancia, legible por todos.
		expect(estado().estado).toBe('sin-configurar');
		expect(statSync(entorno.HERMESFAR_NUBE_ESTADO).mode & 0o777).toBe(0o644);
	});

	it.skipIf(!disponible)('sin el repositorio creado, falla y dice qué falta', () => {
		respaldoLocal('20261228T043000Z', 'Rayuela');
		const r = correr([]);
		expect(r.status).not.toBe(0);
		expect(r.stderr).toContain('--iniciar');
	});

	it.skipIf(!disponible)('crea el repositorio, sube y lo que queda en la nube está cifrado', () => {
		expect(correr(['--iniciar']).status).toBe(0);
		const r = correr([]);
		expect(r.stderr).toBe('');
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('1 instantáneas');
		expect(estado().estado).toBe('ok');
		expect(Date.now() - new Date(estado().cuando).getTime()).toBeLessThan(60_000);
		const archivos = todosLosArchivos(drive);
		expect(archivos.length).toBeGreaterThan(3);
		for (const a of archivos) {
			const contenido = readFileSync(a);
			expect(contenido.includes('Rayuela')).toBe(false);
			expect(contenido.includes('TextoSecretoDeLaMedia')).toBe(false);
			expect(contenido.includes('SQLite format')).toBe(false);
		}
	}, 60_000);

	it.skipIf(!disponible)('la segunda subida deduplica: lo que no cambió no se vuelve a subir', () => {
		const tamano = () => todosLosArchivos(drive).reduce((t, a) => t + statSync(a).size, 0);
		const antes = tamano();
		respaldoLocal('20261229T043000Z', 'Ficciones');
		const r = correr([]);
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('2 instantáneas');
		// La carpeta nueva casi no suma: los archivos parecidos se guardan por partes compartidas.
		expect(tamano() - antes).toBeLessThan(40_000);
	}, 60_000);

	it.skipIf(!disponible)('restaura la última instantánea y la base abre con sus libros', () => {
		const destino = join(raiz, 'restaurado');
		const r = correr(['--restaurar', destino]);
		expect(r.status).toBe(0);
		const base = new Database(join(destino, origen, 'hermesfar-20261229T043000Z', 'hermesfar.db'), { readonly: true });
		expect((base.prepare('SELECT titulo FROM libros').get() as { titulo: string }).titulo).toBe('Ficciones');
		base.close();
		expect(readFileSync(join(destino, origen, 'hermesfar-20261228T043000Z', 'media', 'abc.txt'), 'utf8')).toContain('Rayuela');
	}, 60_000);

	it.skipIf(!disponible)('con otra contraseña no se puede leer nada', () => {
		const otra = join(raiz, 'otra-clave');
		writeFileSync(otra, 'no-es-la-contraseña\n');
		const antes = readFileSync(entorno.HERMESFAR_NUBE_ESTADO, 'utf8');
		const r = correr([], { RESTIC_PASSWORD_FILE: otra });
		expect(r.status).not.toBe(0);
		// Una subida que falla no toca el estado: la vigilancia ve la última buena.
		expect(readFileSync(entorno.HERMESFAR_NUBE_ESTADO, 'utf8')).toBe(antes);
		expect(correr(['--ver'], { RESTIC_PASSWORD_FILE: otra }).status).not.toBe(0);
	});

	it.skipIf(!disponible)('aplica la retención', () => {
		const r = correr([], { HERMESFAR_NUBE_RETENCION: '--keep-last 1', HERMESFAR_NUBE_VERIFICAR: '1' });
		expect(r.status).toBe(0);
		expect(r.stdout).toContain('Verificación');
		expect(r.stdout).toContain('1 instantáneas');
		const lista = execFileSync('bash', [SCRIPT, '--ver'], { env: entorno, encoding: 'utf8' });
		expect(lista).toContain('1 snapshots');
	}, 60_000);
});
