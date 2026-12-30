/**
 * La migración única del legado (scripts/migrar-legado.ts): trae los 553 libros, sus 27 préstamos y los géneros, y se
 * puede repetir sin duplicar nada. Se borra junto con legado/ después de migrar producción (docs/despliegue/receta.md).
 */

import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';

const datos = mkdtempSync(join(tmpdir(), 'hermesfar-migracion-'));
afterAll(() => rmSync(datos, { recursive: true, force: true }));

const correr = (): string =>
	execFileSync(process.execPath, ['scripts/migrar-legado.ts'], { encoding: 'utf8', env: { ...process.env, HERMESFAR_DATOS: datos, NODE_ENV: 'test' } });

const contar = (sql: string): number => {
	const b = new Database(join(datos, 'hermesfar.db'), { readonly: true });
	try { return (b.prepare(sql).get() as { n: number }).n; } finally { b.close(); }
};

const filasCsv = (ruta: string): number => readFileSync(ruta, 'utf8').trim().split('\n').length - 1;

describe('la migración del legado', () => {
	it('trae los libros, los préstamos, los géneros y el resto del sitio, y repetirla no duplica nada', { timeout: 120_000 }, () => {
		const generos = filasCsv('legado/bds/generos.csv');
		expect(correr()).toContain(`Migrado: 553 libros (27 prestados), 22 obras nuevas (de 22), 5 secciones del CV, 5 páginas, ${generos} libros con género.`);
		const conteo = () => ({
			libros: contar('SELECT COUNT(*) AS n FROM libros'),
			prestamos: contar('SELECT COUNT(*) AS n FROM prestamos WHERE hasta IS NULL'),
			conGenero: contar('SELECT COUNT(*) AS n FROM libros WHERE genero IS NOT NULL'),
			sinGenero: contar('SELECT COUNT(*) AS n FROM libros WHERE genero IS NULL AND subgenero IS NULL AND subgenero2 IS NULL'),
			obras: contar('SELECT COUNT(*) AS n FROM obras'),
			cv: contar('SELECT COUNT(*) AS n FROM cv_entradas'),
			archivos: contar('SELECT COUNT(*) AS n FROM archivos'),
			redirecciones: contar('SELECT COUNT(*) AS n FROM redirecciones'),
		});
		const primera = conteo();
		expect(primera).toMatchObject({ libros: 553, prestamos: 27, conGenero: generos, sinGenero: 553 - generos, obras: 22 });
		expect(contar('SELECT COUNT(*) AS n FROM prestatarios')).toBe(0);

		expect(correr()).toMatch(/^El legado ya se migró \(.+\)\. Géneros puestos ahora: 0\.$/m);
		expect(conteo()).toEqual(primera);
	});

	it('el género que Hermes cambió o sacó desde el panel no se pisa; uno que falta, se completa', { timeout: 60_000 }, () => {
		const b = new Database(join(datos, 'hermesfar.db'));
		const [a, c, d] = b.prepare('SELECT id FROM libros WHERE genero IS NOT NULL ORDER BY id LIMIT 3').all() as Array<{ id: number }>;
		b.prepare("UPDATE libros SET genero = 'Arte', subgenero = 'Música', subgenero2 = NULL, actualizado_en = '2026-12-30T12:00:00.000Z' WHERE id = ?").run(a.id);
		b.prepare("UPDATE libros SET genero = NULL, subgenero = NULL, subgenero2 = NULL, actualizado_en = '2026-12-30T12:00:00.000Z' WHERE id = ?").run(d.id);
		b.prepare('UPDATE libros SET genero = NULL, subgenero = NULL, subgenero2 = NULL WHERE id = ?').run(c.id);
		b.close();
		expect(correr()).toContain('Géneros puestos ahora: 1.');
		expect(contar(`SELECT COUNT(*) AS n FROM libros WHERE id = ${a.id} AND genero = 'Arte'`)).toBe(1);
		expect(contar(`SELECT COUNT(*) AS n FROM libros WHERE id = ${c.id} AND genero IS NOT NULL`)).toBe(1);
		expect(contar(`SELECT COUNT(*) AS n FROM libros WHERE id = ${d.id} AND genero IS NULL`)).toBe(1);
	});
});
