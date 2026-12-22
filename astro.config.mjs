// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// Todo se arma en el servidor desde SQLite: el contenido cambia cuando Hermes guarda, así que no se prerenderiza nada.
// La caché de las páginas vive en memoria y se vacía en cada escritura (src/lib/cache.ts).
export default defineConfig({
	output: 'server',
	// El tope de cuerpo del adaptador (1 GiB de fábrica) baja a lo que admite la subida más grande; el middleware pone
	// topes más chicos por ruta antes de leer nada.
	adapter: node({ mode: 'standalone', bodySizeLimit: 45 * 1024 * 1024 }),
	site: process.env.HERMESFAR_ORIGEN || 'http://localhost:4321',
	trailingSlash: 'never',
	security: {
		// Rechaza los POST, PUT, PATCH y DELETE de formularios que vienen de otro origen.
		checkOrigin: true,
	},
	build: {
		// Sin estilos en línea: la CSP permite solo hojas propias.
		inlineStylesheets: 'never',
	},
	vite: {
		build: { assetsInlineLimit: 0 },
		ssr: { external: ['better-sqlite3', '@node-rs/argon2', 'sharp'] },
	},
	devToolbar: { enabled: false },
});
