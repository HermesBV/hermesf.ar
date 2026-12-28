// El tema claro u oscuro: sigue al sistema hasta que la persona elige uno, y lo recuerda en este navegador.
// Va como archivo aparte (no en línea) porque la CSP no admite scripts en línea; se carga en el <head> para no
// mostrar un destello del otro tema. Si la vBiblioteca está en su subdominio, <html data-dominio-tema> trae el dominio
// (hermesf.ar) y la elección va también en una cookie de ese dominio, así vale en los dos lados.
(() => {
	const raiz = document.documentElement;
	const dominio = raiz.dataset.dominioTema;
	const deCookie = () => (document.cookie.match(/(?:^|;\s*)tema=(claro|oscuro)/) || [])[1];
	try {
		const guardado = (dominio && deCookie()) || localStorage.getItem('tema');
		if (guardado === 'claro' || guardado === 'oscuro') raiz.dataset.tema = guardado;
	} catch {}
	document.addEventListener('click', (ev) => {
		const boton = ev.target instanceof Element ? ev.target.closest('[data-alternar-tema]') : null;
		if (!boton) return;
		const oscuro = raiz.dataset.tema ? raiz.dataset.tema === 'oscuro' : matchMedia('(prefers-color-scheme: dark)').matches;
		const nuevo = oscuro ? 'claro' : 'oscuro';
		raiz.dataset.tema = nuevo;
		try { localStorage.setItem('tema', nuevo); } catch {}
		if (dominio) document.cookie = `tema=${nuevo}; Domain=${dominio}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
	});
})();
