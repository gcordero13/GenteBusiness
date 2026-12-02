# Agente de Control de Acceso - Sanchez Business & Corp

Programa que corre en el servidor de N3000 (**SVRVM**) y conecta el portal con
el control de acceso de las oficinas:

- cada 10 segundos busca en el portal los cambios pendientes (tarjeta nueva,
  cambio de puertas, retiro de accesos), los guarda en la base de datos de
  N3000 (`iCCard3000.mdb`) y los sube a las controladoras de las puertas;
- cada 5 minutos envía al portal una foto (solo lectura) de las tarjetas,
  puertas y permisos de las 5 controladoras de oficinas.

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
