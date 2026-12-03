# Agente de Control de Acceso - Sanchez Business & Corp

Programa que corre en el servidor de N3000 (**SVRVM**) y conecta el portal con
el control de acceso de las oficinas:

- cada 10 segundos busca en el portal los cambios pendientes (tarjeta nueva,
  cambio de puertas, retiro de accesos), los guarda en la base de datos de
  N3000 (`iCCard3000.mdb`) y los sube a las controladoras de las puertas;
- cada 5 minutos envía al portal una foto (solo lectura) de las tarjetas,
  puertas y permisos de las 5 controladoras de oficinas;
- lee el nivel de tóner/tinta, el contador de páginas y el estado de las
  impresoras registradas en Inventario de TI › Impresoras (SNMP, solo lectura)
  y lo envía al portal (ver "Impresoras" más abajo).

Es un solo archivo `AgenteControlAcceso.exe` (32 bits, incluye .NET): no hay que
instalar nada más en el servidor.

## Reglas de seguridad que el agente cumple siempre

- Solo habla con las controladoras cuyo número de serie está en
  `CONTROLADORAS_SN`. Cualquier otra se rechaza antes de enviar nada.
- Nunca borra todo ni hace cargas masivas en una controladora: solo agrega o
  modifica **una tarjeta**, o borra **una tarjeta** cuando el portal pidió
  explícitamente quitarle sus últimas puertas en esa controladora.
- Antes de subir una tarjeta, consulta lo que la controladora ya tiene y lo
  conserva: una puerta solo se quita si el cambio del portal la pidió quitar.
  Si la controladora no responde a esa consulta, no se le escribe nada.
- Antes de la primera escritura de cada día copia la base a
  `BACKUP\agente-AAAAMMDD.mdb` (en la carpeta de la base) y conserva las 3 más
  recientes.
- Cada cambio deja una línea en el registro de operaciones de N3000
  (usuario "Agente Portal") con quién lo pidió, las puertas, y cómo quedó cada
  controladora antes y después.
- Con `ESCRITURA_HABILITADA=false` (valor inicial) no aplica ningún cambio: solo
  lee y envía la foto al portal.
- A las impresoras **nunca les escribe nada**: solo hace consultas SNMP de
  lectura (GET y GETNEXT). El programa no tiene ninguna función para cambiar
  la configuración de una impresora (una prueba automática lo verifica).

## Instalación (una sola vez, en SVRVM)

1. Cree la carpeta `C:\AgenteControlAcceso\` y copie ahí
   `AgenteControlAcceso.exe`.
2. En esa misma carpeta cree el archivo `.env` (copie `.env.example` y cámbiele
   el nombre; si Windows oculta las extensiones, en el Bloc de notas use
   "Guardar como" con el nombre entre comillas: `".env"`). Complete:
   ```
   PORTAL_URL=https://gente-business.vercel.app
   ACCESS_AGENT_SECRET=<el mismo valor configurado en el portal>
   N3K_MDB=C:\N3000\iCCard3000.mdb
   N3K_DB_PASSWORD=<contraseña de la base de N3000>
   CONTROLADORAS_SN=223181630,223181853,223303476,225011114,223206462
   ESCRITURA_HABILITADA=false
   ```
   Sin espacios ni comillas alrededor de los valores. Este archivo contiene la
   contraseña de la base: no lo copie a ningún otro lugar.
3. **Prueba de solo lectura.** Abra PowerShell en la carpeta y ejecute, con el
   número de la tarjeta "G prueba":
   ```
   .\AgenteControlAcceso.exe --probar <tarjeta>
   ```
   Muestra la persona y sus puertas según N3000 y, para cada una de las 5
   controladoras, el paquete enviado y la respuesta (en hexadecimal) de la
   consulta de estado y de la consulta de esa tarjeta, junto con lo que N3000
   dice que debería tener. No escribe nada. Guarde esa salida y revísela con
   sistemas antes de seguir: confirma que las controladoras entienden el
   protocolo tal como lo usa el agente.
4. Opcional: `.\AgenteControlAcceso.exe --snapshot-una-vez` lee la foto de
   N3000, muestra cuántas controladoras, puertas, personas y permisos encontró
   y la envía al portal.
5. Abra el programa con doble clic. Debe aparecer la ventana
   "=== Agente de Control de Acceso - Sanchez Business & Corp ===" con la
   última conexión al portal, las controladoras (✓ responde / x no responde) y
   los últimos cambios. Mientras `ESCRITURA_HABILITADA=false` los cambios del
   portal quedan pendientes y la ventana dice "Escritura deshabilitada".
6. Para empezar a aplicar cambios: cierre la ventana, cambie a
   `ESCRITURA_HABILITADA=true` en `.env`, abra de nuevo el programa y haga la
   primera prueba desde el portal solo con la tarjeta "G prueba".
7. Para que arranque solo al iniciar sesión en Windows:
   ```
   .\AgenteControlAcceso.exe --install-startup
   ```
   Esto crea "Agente de Control de Acceso.cmd" en la carpeta Inicio del
   usuario, que abre el programa desde `C:\AgenteControlAcceso\` (así encuentra
   su `.env`). Si mueve la carpeta, vuelva a ejecutar este comando.

Solo puede haber un agente abierto a la vez en el servidor.

## Impresoras (nivel de tóner y tinta)

No hace falta configurar nada en el `.env`: el agente usa la misma
`PORTAL_URL` y el mismo `ACCESS_AGENT_SECRET`. Las impresoras se dan de alta en
el portal (Inventario de TI › Impresoras) con su IP y su comunidad SNMP
(normalmente `public`).

- Cada 5 minutos el agente pide al portal la lista de impresoras activas. Lee
  enseguida las nuevas o las que se editaron, y las demás cada
  `intervalo_min` minutos (lo define el portal, normalmente 30).
- Por cada impresora consulta por SNMP v2c (UDP 161, 2 segundos de espera y 2
  reintentos) el modelo, el número de serie, el contador de páginas, el estado
  (lista, imprimiendo, advertencia, error…), las alertas (poco papel, atasco,
  puerta abierta, sin tóner…) y cada consumible con su porcentaje (tóner,
  tinta, tambor, depósito de residuos). Si no responde, el portal la muestra
  "Sin respuesta" con el mensaje "La impresora no respondió (IP)".
- Envía todas las lecturas al portal en un solo paquete.
- Funciona igual con `ESCRITURA_HABILITADA=false` o `true` (solo lee) y corre
  aparte del control de acceso: una impresora apagada no retrasa los cambios
  de puertas.
- La ventana muestra una línea como
  `Impresoras: 5 leídas, 1 sin respuesta, última lectura 09:30`.

El servidor debe poder llegar a la IP de cada impresora por UDP 161 (si están
en otra subred, el firewall o el router deben permitirlo) y la impresora debe
tener SNMP activado con esa comunidad.

**Prueba de una impresora (solo lectura):**
```
.\AgenteControlAcceso.exe --probar-impresora 192.168.30.136
.\AgenteControlAcceso.exe --probar-impresora 192.168.30.136 otracomunidad
```
Muestra todos los valores SNMP recibidos (una línea por valor) y la lectura
tal como se enviaría al portal, en JSON. No envía nada al portal ni escribe
nada en la impresora. No necesita el `.env`.

## Problemas frecuentes

- **La ventana muestra un error y "Presiona Enter para cerrar"**: casi siempre
  falta o está mal escrita una línea del `.env`, o la ruta `N3K_MDB` no existe.
- **"Último error: Portal: El portal respondió 401"**: `ACCESS_AGENT_SECRET` no
  coincide con el del portal.
- **Un cambio queda en error "Guardado en N3000; no se pudo subir a …"**: la
  base de N3000 ya tiene el cambio, pero esa controladora no respondió. Revise
  que esté encendida y en red, y use *Reintentar* en el Historial del portal.
- **"La base de datos de N3000 está bloqueada"**: N3000 estaba guardando al
  mismo tiempo; el agente lo reintenta solo en el siguiente ciclo.
- **"La tarjeta ya existe en N3000 (nombre)"**: esa tarjeta ya está asignada a
  otra persona en N3000.
- **Una impresora sale siempre "La impresora no respondió"**: pruebe
  `--probar-impresora <ip>` desde el servidor. Si tampoco responde, revise que
  la impresora esté encendida, que tenga SNMP activado con esa comunidad y que
  la red permita UDP 161 desde el servidor hasta ella.
- **Un consumible dice "Nivel desconocido"**: la impresora no informa un
  porcentaje para ese consumible (muchas solo dicen "queda algo"); es normal en
  algunos depósitos de residuos.
- **"Impresoras: … (error: El portal respondió 404 …)"**: el portal todavía no
  tiene la sección de impresoras publicada; el control de acceso sigue
  funcionando igual.

## Desarrollo

Requiere el SDK de .NET 9. Las pruebas usan el proveedor Jet 4.0 (solo 32 bits)
y crean una base `.mdb` temporal; nunca escriben la base real.

```
dotnet build AccessAgent.csproj
dotnet test tests/AccessAgent.Tests.csproj
dotnet publish AccessAgent.csproj -c Release -o publish
```

La publicación deja un único `publish\AgenteControlAcceso.exe`. El `.env` local
de desarrollo apunta a una **copia** de la base; la prueba contra esa copia es
de solo lectura y se omite si la copia no existe.

Las pruebas de impresoras usan respuestas SNMP guardadas en el mismo formato
que imprime `--probar-impresora` (`oid = TIPO: valor`): para agregar una
impresora nueva a las pruebas basta con pegar esa salida (sin números de
serie) en `tests/ImpresorasTests.cs`.
