# hermesf.ar: las alertas

Hermes recibe un aviso cuando algo falla, y algunas novedades, por **Telegram**, **email** o **Signal**: uno, varios o
todos. Todo se configura con variables de entorno en `/etc/hermesfar/env` (en el VPS, nunca en el repo), a partir de
`deploy/env.ejemplo`. El código: `src/lib/alertas.ts`.

**Hasta que Hermes elija un canal**, `HERMESFAR_ALERTAS` queda vacía: no es un error. Las alertas quedan en el registro
(`journalctl`), y `alertar.ts --probar` lo dice y termina bien.

**Recomendación:** Telegram más email. Telegram llega al instante y es lo más simple de configurar; el email queda como
registro y como respaldo si Telegram falla. Signal es posible, pero cuesta bastante más (abajo).

## Qué avisa

| Cuándo | Nivel | Quién lo detecta |
| --- | --- | --- |
| El sitio no responde (dos veces seguidas), y cuando vuelve | error / aviso | la vigilancia, cada 5 minutos |
| Cualquier tarea programada termina con error (el sitio, el respaldo, el scraper, la vigilancia) | error | systemd (`hermesfar-alerta@`) |
| El respaldo diario falló, o el último tiene más de 36 horas | error | el respaldo y la vigilancia |
| El respaldo en la nube falló (`docs/respaldo-nube.md`) | error | systemd (`hermesfar-alerta@`) |
| El respaldo en la nube no sube hace más de 3 días | error | la vigilancia (a lo sumo una vez por día) |
| El respaldo en la nube no está configurado | aviso | la vigilancia (una vez por semana) |
| El scraper no entiende la página del IIEP, o falló (no publica nada) | error | el scraper |
| El scraper publicó un informe nuevo | info | el scraper |
| El IIEP publicó un informe sin Hermes como colaborador (no se publica) | aviso | el scraper |
| El scraper no corre bien hace más de 40 días | aviso | la vigilancia (a lo sumo una vez por semana) |
| Queda poco disco (menos del 10 % o de 1 GB) | aviso | la vigilancia |
| Más de 30 ingresos fallidos en una hora (alguien probando contraseñas) | aviso | la vigilancia |
| La base no pasa la verificación rápida | error | la vigilancia (una vez por día) |
| Alguien aceptó una invitación, agregó una llave o cambió su contraseña y su código | aviso | el sitio |

La misma alerta no se repite durante una hora (`HERMESFAR_ALERTAS_SILENCIO`, en minutos). `HERMESFAR_ALERTAS_NIVEL`
dice desde qué nivel se avisa: `info` (todo, lo de fábrica), `aviso` o `error`.

## Configurar cada canal

Después de cambiar `/etc/hermesfar/env`, probar:

```
ssh h-vps
cd /opt/hermesfar/actual
sudo -u hermesfar bash -c 'set -a; . /etc/hermesfar/env; HERMESFAR_DATOS=/var/lib/hermesfar node scripts/alertar.ts --probar'
```

Dice por qué canales salió la prueba y cuáles fallaron. No hace falta reiniciar nada: cada tarea lee el archivo al
arrancar, y el sitio lo lee al reiniciarse (`sudo systemctl restart hermesfar`, para las alertas de invitaciones y
llaves).

### Telegram

1. En Telegram, hablarle a **@BotFather**, mandarle `/newbot` y elegir un nombre (por ejemplo, «hermesf.ar avisos»).
   Devuelve el **token**, algo como `123456789:AAE…`.
2. Abrir el chat con el bot nuevo y mandarle cualquier mensaje (si no, el bot no le puede escribir a Hermes).
3. Para saber el **id del chat**, desde la PC: `curl -s https://api.telegram.org/bot<TOKEN>/getUpdates` y buscar
   `"chat":{"id":…}`.
4. En `/etc/hermesfar/env`:
   ```
   HERMESFAR_ALERTAS=telegram
   HERMESFAR_TELEGRAM_TOKEN=123456789:AAE…
   HERMESFAR_TELEGRAM_CHAT=<el id>
   ```

El token permite mandar mensajes como el bot: no va a ningún otro lado. Si se filtra, en @BotFather, `/revoke`.

### Email

Hace falta una cuenta que pueda mandar mails por SMTP. Lo más simple es una cuenta de Gmail con verificación en dos
pasos y una **contraseña de aplicación** (Cuenta de Google → Seguridad → Contraseñas de aplicaciones). Conviene que no
sea la cuenta personal de Hermes, sino una solo para esto.

```
HERMESFAR_ALERTAS=telegram,email
HERMESFAR_SMTP_HOST=smtp.gmail.com
HERMESFAR_SMTP_PUERTO=587
HERMESFAR_SMTP_USUARIO=avisos.hermesfar@gmail.com
HERMESFAR_SMTP_CLAVE=<la contraseña de aplicación>
HERMESFAR_SMTP_DE=avisos.hermesfar@gmail.com
HERMESFAR_SMTP_PARA=<el email de Hermes>
```

Con el puerto 587 la conexión se cifra con STARTTLS (obligatorio); con 465, TLS directo. Otro proveedor (el SMTP de un
dominio propio, uno transaccional) anda igual con sus datos.

### Signal (opcional)

Signal no tiene una API para bots. Hace falta **signal-cli**, un programa que hace de cliente de Signal en el VPS, con
su propia API REST (la imagen de Docker `bbernhard/signal-cli-rest-api`):

- **Un número propio para el VPS**, registrado en Signal (otra línea, o un número virtual que reciba SMS). También se
  puede vincular signal-cli como dispositivo de la cuenta de Hermes, pero entonces los avisos llegan como «nota para mí
  mismo», que no suena.
- **Unos 200 a 300 MB de memoria** (Java), en un VPS de 1 GB que comparte con ERP-H: casi un tercio de la máquina.
- **Mantenimiento:** signal-cli hay que actualizarlo cada pocos meses. Si no, Signal deja de aceptarlo cuando cambia su
  protocolo, y las alertas dejan de llegar sin aviso.

Si Hermes igual lo quiere: levantar el contenedor escuchando solo en `127.0.0.1:8080`, registrar el número (su
documentación lo explica) y:

```
HERMESFAR_ALERTAS=telegram,email,signal
HERMESFAR_SIGNAL_URL=http://127.0.0.1:8080
HERMESFAR_SIGNAL_DE=+54911…     # el número del VPS
HERMESFAR_SIGNAL_PARA=+54911…   # el de Hermes (varios, separados por coma)
```

**Recomendación:** no, por ahora. Telegram da lo mismo sin un número extra, sin la memoria y sin el mantenimiento.

## El canal falso (para probar)

`HERMESFAR_ALERTAS=archivo` con `HERMESFAR_ALERTAS_ARCHIVO=/ruta/alertas.jsonl` escribe una línea JSON por alerta en ese
archivo. Lo usan las pruebas (`tests/alertas.test.ts`, que además prueban Telegram, Signal y el email contra servidores
locales falsos) y sirve para ver en la PC qué se mandaría, sin mandar nada.
