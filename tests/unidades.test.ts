/**
 * deploy/unidades.sh: que la instalación deje las unidades de systemd iguales a las de la versión, y que volver a otra
 * versión las deje como estaban. Con carpetas temporales y un systemctl falso que anota lo que le piden.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SCRIPT = resolve('deploy/unidades.sh');
const raiz = mkdtempSync(join(tmpdir(), 'hermesfar-unidades-'));
const etc = join(raiz, 'etc');
const registro = join(raiz, 'systemctl.log');
const systemctl = join(raiz, 'systemctl');
writeFileSync(systemctl, `#!/bin/sh\necho "$*" >> "${registro}"\n`);
chmodSync(systemctl, 0o755);

const TIMER = (cuando: string) => `[Unit]\nDescription=x\n\n[Timer]\nOnCalendar=${cuando}\n\n[Install]\nWantedBy=timers.target\n`;
const ONESHOT = '[Unit]\nDescription=x\n\n[Service]\nType=oneshot\nExecStart=/bin/true\n';
const SITIO = '[Unit]\nDescription=sitio\n\n[Service]\nExecStart=/bin/true\n\n[Install]\nWantedBy=multi-user.target\n';

/** Una versión: una carpeta con deploy/systemd/ y esas unidades. */
const version = (nombre: string, unidades: Record<string, string>): string => {
	const carpeta = join(raiz, nombre);
	mkdirSync(join(carpeta, 'deploy/systemd'), { recursive: true });
	for (const [archivo, texto] of Object.entries(unidades)) writeFileSync(join(carpeta, 'deploy/systemd', archivo), texto);
	return carpeta;
};

const sincronizar = (carpeta: string): { salida: string; llamadas: string[] } => {
	rmSync(registro, { force: true });
	const salida = execFileSync('bash', ['-c', `. "${SCRIPT}" && sincronizar_unidades "$1"`, 'x', carpeta], {
		env: { ...process.env, HERMESFAR_SYSTEMD: etc, HERMESFAR_SYSTEMCTL: systemctl, HERMESFAR_EXEC_PERMITIDO: '^/bin/true$' },
		encoding: 'utf8',
	});
	const llamadas = existsSync(registro) ? readFileSync(registro, 'utf8').trim().split('\n') : [];
	return { salida, llamadas };
};

const A = version('a', {
	'hermesfar.service': SITIO,
	'hermesfar-alerta@.service': ONESHOT,
	'hermesfar-informes.service': ONESHOT,
	'hermesfar-informes.timer': TIMER('*-*-15 10:00:00'),
	'hermesfar-vigilar.service': ONESHOT,
	'hermesfar-vigilar.timer': TIMER('*:0/5'),
});
const B = version('b', {
	'hermesfar.service': SITIO,
	'hermesfar-alerta@.service': ONESHOT,
	'hermesfar-informes.service': ONESHOT,
	'hermesfar-informes.timer': TIMER('*-*-08 10:00:00'),
	'hermesfar-nube.service': ONESHOT,
	'hermesfar-nube.timer': TIMER('*-*-* 05:30:00'),
});

afterAll(() => rmSync(raiz, { recursive: true, force: true }));

describe('sincronizar_unidades', () => {
	beforeEach(() => rmSync(etc, { recursive: true, force: true }));

	it('la primera vez copia todo, habilita lo que tiene [Install] y arranca los timers', () => {
		const { llamadas } = sincronizar(A);
		expect(readFileSync(join(etc, 'hermesfar-informes.timer'), 'utf8')).toContain('*-*-15');
		expect(llamadas[0]).toBe('daemon-reload');
		expect(llamadas).toContain('enable hermesfar.service');
		expect(llamadas).not.toContain('start hermesfar.service'); // el sitio lo reinicia quien llama
		expect(llamadas).toContain('enable hermesfar-informes.timer');
		expect(llamadas).toContain('start hermesfar-informes.timer');
		expect(llamadas).toContain('start hermesfar-vigilar.timer');
		expect(llamadas.some((l) => l.includes('alerta@'))).toBe(false); // una plantilla no se habilita
		expect(llamadas.some((l) => /hermesfar-(informes|vigilar)\.service/.test(l))).toBe(false);
	});

	it('sin cambios no toca systemd', () => {
		sincronizar(A);
		const { salida, llamadas } = sincronizar(A);
		expect(salida).toContain('sin cambios');
		expect(llamadas).toEqual([]);
	});

	it('una versión nueva: reinicia el timer que cambió, arranca el nuevo y saca el que ya no está', () => {
		sincronizar(A);
		mkdirSync(join(etc, 'hermesfar.service.d'));
		writeFileSync(join(etc, 'hermesfar.service.d/local.conf'), '[Service]\nMemoryMax=300M\n');
		const { llamadas } = sincronizar(B);
		expect(readFileSync(join(etc, 'hermesfar-informes.timer'), 'utf8')).toContain('*-*-08');
		expect(existsSync(join(etc, 'hermesfar-vigilar.timer'))).toBe(false);
		expect(existsSync(join(etc, 'hermesfar-vigilar.service'))).toBe(false);
		expect(existsSync(join(etc, 'hermesfar-nube.timer'))).toBe(true);
		expect(existsSync(join(etc, 'hermesfar.service.d/local.conf'))).toBe(true); // los ajustes locales no se tocan
		// Lo que sobra se deshabilita antes del daemon-reload; después, lo nuevo y lo cambiado.
		expect(llamadas.indexOf('disable --now hermesfar-vigilar.timer')).toBeLessThan(llamadas.indexOf('daemon-reload'));
		expect(llamadas).toContain('enable hermesfar-nube.timer');
		expect(llamadas).toContain('start hermesfar-nube.timer');
		expect(llamadas).toContain('restart hermesfar-informes.timer');
		expect(llamadas).not.toContain('enable hermesfar.service'); // no cambió
	});

	it('volver a la versión anterior deja las unidades como estaban', () => {
		sincronizar(A);
		sincronizar(B);
		const { llamadas } = sincronizar(A);
		expect(readFileSync(join(etc, 'hermesfar-informes.timer'), 'utf8')).toContain('*-*-15');
		expect(existsSync(join(etc, 'hermesfar-nube.timer'))).toBe(false);
		expect(existsSync(join(etc, 'hermesfar-vigilar.timer'))).toBe(true);
		expect(llamadas).toContain('disable --now hermesfar-nube.timer');
		expect(llamadas).toContain('start hermesfar-vigilar.timer');
		expect(llamadas).toContain('restart hermesfar-informes.timer');
	});

	it('si un paso de systemctl falla, sigue con los demás y termina con error', () => {
		sincronizar(A);
		writeFileSync(systemctl, `#!/bin/sh\necho "$*" >> "${registro}"\n[ "$*" = "start hermesfar-nube.timer" ] && exit 1\nexit 0\n`);
		try {
			let codigo = 0;
			let salida = '';
			try { sincronizar(B); } catch (e) { codigo = (e as { status: number }).status; salida = String((e as { stdout: string }).stdout); }
			expect(codigo).toBe(1);
			expect(salida).toContain('falló');
			expect(readFileSync(registro, 'utf8')).toContain('restart hermesfar-informes.timer'); // siguió
		} finally {
			writeFileSync(systemctl, `#!/bin/sh\necho "$*" >> "${registro}"\n`);
		}
	});

	it('una unidad que corre algo fuera del sitio no se instala, ni ninguna otra de esa versión', () => {
		sincronizar(A);
		const C = version('c', { 'hermesfar.service': SITIO, 'hermesfar-otra.service': '[Service]\nType=oneshot\nExecStart=/usr/bin/curl http://ejemplo\n' });
		let codigo = 0;
		try { sincronizar(C); } catch (e) { codigo = (e as { status: number }).status; }
		expect(codigo).toBe(1);
		expect(existsSync(join(etc, 'hermesfar-otra.service'))).toBe(false);
		expect(existsSync(join(etc, 'hermesfar-vigilar.timer'))).toBe(true);
	});

	it('las unidades del repo corren solo lo del sitio', () => {
		const salida = execFileSync('bash', ['-c', `. "${SCRIPT}" && sincronizar_unidades "$1"`, 'x', resolve('.')], {
			env: { ...process.env, HERMESFAR_SYSTEMD: join(raiz, 'repo-etc'), HERMESFAR_SYSTEMCTL: systemctl },
			encoding: 'utf8',
		});
		expect(salida).toContain('+ hermesfar.service');
	});

	it('una versión sin deploy/systemd no toca nada', () => {
		sincronizar(A);
		const vieja = join(raiz, 'sin-unidades');
		mkdirSync(vieja, { recursive: true });
		const { salida, llamadas } = sincronizar(vieja);
		expect(salida).toContain('no trae unidades');
		expect(llamadas).toEqual([]);
		expect(existsSync(join(etc, 'hermesfar-informes.timer'))).toBe(true);
	});
});
