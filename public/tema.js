// El tema claro u oscuro: sigue al sistema hasta que la persona elige uno, y lo recuerda en este navegador.
// Va como archivo aparte (no en línea) porque la CSP no admite scripts en línea; se carga en el <head> para no
// mostrar un destello del otro tema.
(() => {
	const raiz = document.documentElement;
	try {
		const guardado = localStorage.getItem('tema');
		if (guardado === 'claro' || guardado === 'oscuro') raiz.dataset.tema = guardado;
	} catch {}
	document.addEventListener('click', (ev) => {
		const boton = ev.target instanceof Element ? ev.target.closest('[data-alternar-tema]') : null;
		if (!boton) return;
		const oscuro = raiz.dataset.tema ? raiz.dataset.tema === 'oscuro' : matchMedia('(prefers-color-scheme: dark)').matches;
		const nuevo = oscuro ? 'claro' : 'oscuro';
		raiz.dataset.tema = nuevo;
		try { localStorage.setItem('tema', nuevo); } catch {}
	});
})();
