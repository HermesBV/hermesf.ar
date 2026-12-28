/** El buscador de la vBiblioteca, en el navegador. */

const normalizar = (texto: string): string => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Recalcula las barras del gráfico con los libros que se ven (los altos van en clases: la CSP no admite `style`). */
const actualizarGrafico = (visibles: HTMLElement[]): void => {
	const grafico = document.querySelector<HTMLElement>('[data-grafico]');
	if (!grafico) return;
	const cuentas = new Map<string, number>();
	for (const el of visibles) {
		const g = el.dataset.grupo || '';
		cuentas.set(g, (cuentas.get(g) || 0) + 1);
	}
	const barras = [...grafico.querySelectorAll<HTMLElement>('[data-barra]')];
	const maximo = Math.max(1, ...barras.map((b) => cuentas.get(b.dataset.barra || '') || 0));
	for (const b of barras) {
		const n = cuentas.get(b.dataset.barra || '') || 0;
		const i = b.querySelector('i');
		if (i) i.className = i.className.replace(/\bbarra-\d+\b/, `barra-${n ? Math.max(1, Math.round((n / maximo) * 20)) : 0}`);
		const nombre = b.querySelector('span')?.textContent || '';
		b.title = `${nombre}: ${n}`;
		b.setAttribute('aria-label', `${nombre}: ${n} libros`);
	}
};

export const iniciarBuscador = (): void => {
	const formulario = document.querySelector<HTMLFormElement>('[data-buscador]');
	const entrada = document.querySelector<HTMLInputElement>('#busqueda');
	const recuento = document.querySelector<HTMLElement>('[data-recuento]');
	if (!formulario || !entrada) return;
	document.documentElement.classList.add('con-js');

	// Un filtro cambiado vuelve a pedir la página (el orden y el color los arma el servidor).
	formulario.querySelectorAll('select').forEach((s) => s.addEventListener('change', () => formulario.requestSubmit()));

	// Para contar, un elemento por libro: los huecos del estante o las filas de la tabla (las tarjetas del teléfono repiten).
	const elementos = [...document.querySelectorAll<HTMLElement>('[data-resultados] [data-buscar]')];
	const contables = elementos.filter((e) => e.classList.contains('hueco') || e.tagName === 'TR');
	let espera = 0;
	entrada.addEventListener('input', () => {
		const palabras = normalizar(entrada.value.trim()).split(/\s+/).filter(Boolean);
		for (const el of elementos) {
			const texto = el.dataset.buscar || '';
			el.hidden = !palabras.every((p) => texto.includes(p));
		}
		const visibles = contables.filter((e) => !e.hidden);
		if (recuento) recuento.textContent = String(visibles.length);
		actualizarGrafico(visibles);
		window.clearTimeout(espera);
		espera = window.setTimeout(() => {
			const u = new URL(location.href);
			entrada.value ? u.searchParams.set('q', entrada.value) : u.searchParams.delete('q');
			history.replaceState(null, '', u);
		}, 300);
	});

	// Ordenar por una columna conserva lo que se escribió en el buscador (el link lo armó el servidor antes).
	document.querySelectorAll<HTMLAnchorElement>('a[data-orden]').forEach((a) =>
		a.addEventListener('click', (ev) => {
			const u = new URL(a.href);
			entrada.value ? u.searchParams.set('q', entrada.value) : u.searchParams.delete('q');
			if (u.href !== a.href) { ev.preventDefault(); location.assign(u); }
		}));

	// El lomo que se toca viaja a la tapa de la ficha (transición entre páginas).
	document.addEventListener('click', (ev) => {
		const lomo = ev.target instanceof Element ? ev.target.closest<HTMLElement>('[data-lomo]') : null;
		if (lomo) lomo.style.viewTransitionName = 'libro-elegido';
	});
};
