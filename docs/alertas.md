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
| Cualquier tarea programada termina con error (el sitio, el respaldo, el scraper, la vigilancia; también ERP-H y sus respaldos, `erph*`) | error | systemd (`hermesfar-alerta@`) |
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
| Alguien aceptó una invitación, agregó una llave o cambió su contraseña y su código | aviso | el sitio (la manda la vigilancia, en menos de 5 minutos: el sitio no sale a internet) |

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

### Telegram (el que eligió Hermes)

Hermes eligió Telegram el 29/12/2026. Son cuatro pasos: dos en el teléfono, dos en el VPS. Unos 10 minutos.

**1. Crear el bot** (en el teléfono, en Telegram):

1. Buscar **@BotFather**, el que tiene la tilde azul de verificado, y abrir el chat.
2. Mandarle `/newbot`.
3. Le pide un nombre, que es lo que se ve arriba del chat: por ejemplo, `hermesf.ar avisos`.
4. Le pide un usuario, que tiene que terminar en `bot`: por ejemplo, `hermesfar_avisos_bot`. Si está tomado, otro.
5. Contesta con el **token**, una línea como `123456789:AAEh…`. Es la llave del bot: no mandarla a nadie, no
   guardarla en un chat. Va solo al VPS (paso 3) y, si se quiere, a Bitwarden.

**2. Hablarle al bot una vez.** En el mismo mensaje de @BotFather hay un link `t.me/hermesfar_avisos_bot`: abrirlo y
tocar **Iniciar** (o mandarle `hola`). Sin esto, el bot no le puede escribir a Hermes.

**3. Cargarlo en el VPS** (`ssh h-vps`). Los comandos piden el token sin mostrarlo y sin dejarlo en el historial:

```
read -rsp 'Token del bot: ' TOKEN; echo
curl -s "https://api.telegram.org/bot$TOKEN/getUpdates" | grep -o '"chat":{"id":-\?[0-9]*' | head -n 1
```

La segunda línea muestra algo como `"chat":{"id":987654321`: ese número es el **id del chat**. Si no muestra nada,
falta el paso 2 (mandarle un mensaje al bot) y volver a correrla.

```
read -rp 'Id del chat: ' CHAT
sudo sed -i "s|^HERMESFAR_ALERTAS=.*|HERMESFAR_ALERTAS=telegram|; s|^HERMESFAR_TELEGRAM_TOKEN=.*|HERMESFAR_TELEGRAM_TOKEN=$TOKEN|; s|^HERMESFAR_TELEGRAM_CHAT=.*|HERMESFAR_TELEGRAM_CHAT=$CHAT|" /etc/hermesfar/env
unset TOKEN CHAT
sudo grep -E '^HERMESFAR_(ALERTAS|TELEGRAM_CHAT)=' /etc/hermesfar/env      # telegram y el número
sudo systemctl restart hermesfar
```

El reinicio es para las alertas que manda el sitio (invitaciones, llaves); los timers leen el archivo cada vez.

**4. Probar:**

```
cd /opt/hermesfar/actual
sudo -u hermesfar bash -c 'set -a; . /etc/hermesfar/env; HERMESFAR_DATOS=/var/lib/hermesfar node scripts/alertar.ts --probar'
```

Tiene que decir `Enviada por: telegram`, y en el teléfono llega «Prueba · hermesf.ar — Prueba de alertas»: es solo la
prueba, no falló nada. Si dice
`fallaron: telegram`, el token o el id están mal: volver al paso 3.

**Si el token se filtra:** en @BotFather, `/revoke`, elegir el bot, y cargar el token nuevo con el paso 3. El bot
solo manda mensajes: si alguien más le escribe, no pasa nada.

### Email

Hace falta una cuenta que pueda mandar mails por SMTP. Lo más simple es una cuenta de Gmail con verificación en dos
pasos y una **contraseña de aplicación** (Cuenta de Google → Seguridad → Contraseñas de aplicaciones). Conviene que no
sea la cuenta personal de Hermes, sino una solo para esto.

```
HERMESFAR_ALERTAS=telegram,email
HERMESFAR_SMTP_HOST=smtp.gmail.com
HERMESFAR_SMTP_PUERTO=587
HERMESFAR_SMTP_USUARIO=una-cuenta-solo-para-avisos@gmail.com
HERMESFAR_SMTP_CLAVE=<la contraseña de aplicación>
HERMESFAR_SMTP_DE=una-cuenta-solo-para-avisos@gmail.com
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
