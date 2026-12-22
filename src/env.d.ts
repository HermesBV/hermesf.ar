/// <reference types="astro/client" />

declare namespace App {
	interface Locals {
		/** Quien entró, o null para un visitante. */
		usuario: import('./lib/acceso/tipos.ts').UsuarioActivo | null;
		/** La sesión de quien entró. */
		sesion: import('./lib/acceso/tipos.ts').SesionActiva | null;
		/** La IP del pedido (la que pasa Caddy) y el navegador, para el registro de accesos. */
		ip: string;
		agente: string;
	}
}
