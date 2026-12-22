/** El buscador de la vBiblioteca, en el navegador. */

const normalizar = (texto: string): string => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const iniciarBuscador = (): void => {
	const formulario = document.querySelector<HTMLFormElement>('[data-buscador]');
	const entrada = document.querySelector<HTMLInputElement>('#busqueda');
	const recuento = document.querySelector<HTMLElement>('[data-recuento]');
	if (!formulario || !entrada) return;
	document.documentElement.classList.add('con-js');

	// Un filtro cambiado vuelve a pedir la página (el orden y el color los arma el servidor).
	formulario.querySelectorAll('select').forEach((s) => s.addEventListener('change', () => formulario.requestSubmit()));

	const elementos = [...document.querySelectorAll<HTMLElement>('[data-resultados] [data-buscar]')];
	let espera = 0;
	entrada.addEventListener('input', () => {
		const palabras = normalizar(entrada.value.trim()).split(/\s+/).filter(Boolean);
		let visibles = 0;
		for (const el of elementos) {
			const texto = el.dataset.buscar || '';
			const ve = palabras.every((p) => texto.includes(p));
			el.hidden = !ve;
			if (ve && el.closest('.lista-tarjetas') === null) visibles++;
		}
		if (recuento) recuento.textContent = String(document.querySelector('.estante') ? visibles : elementos.filter((e) => e.tagName === 'TR' && !e.hidden).length);
		window.clearTimeout(espera);
		espera = window.setTimeout(() => {
			const u = new URL(location.href);
			entrada.value ? u.searchParams.set('q', entrada.value) : u.searchParams.delete('q');
			history.replaceState(null, '', u);
		}, 300);
	});

	// El lomo que se toca viaja a la tapa de la ficha (transición entre páginas).
	document.addEventListener('click', (ev) => {
		const lomo = ev.target instanceof Element ? ev.target.closest<HTMLElement>('[data-lomo]') : null;
		if (lomo) lomo.style.viewTransitionName = 'libro-elegido';
	});
};
