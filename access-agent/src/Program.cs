using System.Globalization;
using System.Text;

namespace AccessAgent;

public static class Program
{
    private static readonly TimeSpan IntervaloCambios = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan IntervaloSnapshot = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan ReintentoSnapshot = TimeSpan.FromMinutes(1);

    public static async Task<int> Main(string[] args)
    {
        try { Console.OutputEncoding = Encoding.UTF8; } catch { /* no console */ }
        try { Console.Title = "Agente de Control de Acceso - Sanchez Business & Corp"; } catch { /* no console */ }

        try
        {
            if (args.Contains("--install-startup")) return InstalarInicio();
            var probarImpresora = Array.IndexOf(args, "--probar-impresora");
            if (probarImpresora >= 0)
            {
                if (probarImpresora + 1 >= args.Length || !System.Net.IPAddress.TryParse(args[probarImpresora + 1], out _))
                    throw new ConfigException("Uso: AgenteControlAcceso.exe --probar-impresora <ip> [comunidad]");
                var comunidad = probarImpresora + 2 < args.Length ? args[probarImpresora + 2] : "public";
                return await ProbarImpresora(args[probarImpresora + 1], comunidad);
            }
            var probar = Array.IndexOf(args, "--probar");
            if (probar >= 0)
            {
                if (probar + 1 >= args.Length || !long.TryParse(args[probar + 1], out var tarjeta) || tarjeta <= 0 || tarjeta > uint.MaxValue)
                    throw new ConfigException("Uso: AgenteControlAcceso.exe --probar <número de tarjeta>");
                return await Probar((uint)tarjeta);
            }
            if (args.Contains("--snapshot-una-vez")) return await SnapshotUnaVez();
            await Bucle();
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("El agente no pudo iniciar:");
            Console.Error.WriteLine(ex.Message);
            EsperarEnter();
            return 1;
        }
    }

    private static void EsperarEnter()
    {
        if (Console.IsInputRedirected) return;
        Console.Error.WriteLine();
        Console.Error.WriteLine("Presiona Enter para cerrar esta ventana...");
        Console.ReadLine();
    }

    // ------------------------------------------------------------------ loop

    private static async Task Bucle()
    {
        var cfg = Config.Cargar();
        using var unico = new Mutex(true, @"Global\AgenteControlAcceso_SanchezBusiness", out var esPrimero);
        if (!esPrimero) throw new InvalidOperationException("Ya hay otro Agente de Control de Acceso abierto en este equipo.");

        var db = new N3000Db(cfg.MdbPath, cfg.DbPassword, cfg.ControladorasSn);
        var wg = new WgClient(cfg.ControladorasSn);
        using var portal = new PortalClient(cfg.PortalUrl, cfg.Secret);
        var aplicador = new Aplicador(db, wg, cfg.EscrituraHabilitada);
        var estado = new EstadoMonitor { PortalUrl = cfg.PortalUrl, EscrituraHabilitada = cfg.EscrituraHabilitada };

        // Verify the database opens before entering the loop (errors here keep the window open).
        var catalogo = db.LeerCatalogo();
        AvisarSerialesFaltantes(cfg, catalogo, m => estado.UltimoError = m);

        var responde = new Dictionary<int, bool>();
        var resultadosSinEnviar = new Dictionary<string, ResultadoAgente>();
        var avisadosPendientes = new HashSet<string>();
        var proximoSnapshot = DateTime.Now;

        // Printers (SNMP, read-only) on their own task: independent of ESCRITURA_HABILITADA
        // and never in the way of the Control de acceso loop below.
        _ = Task.Run(() => BucleImpresoras.EjecutarAsync(portal, estado));

        while (true)
        {
            if (DateTime.Now >= proximoSnapshot)
            {
                try
                {
                    catalogo = db.LeerCatalogo();
                    estado.Controladoras.Clear();
                    foreach (var c in catalogo.Controladoras)
                    {
                        responde[c.N3kId] = await wg.RespondeAsync(c.Destino);
                        estado.Controladoras.Add((catalogo.NombreControladora(c.N3kId), c.Ip, responde[c.N3kId]));
                    }
                    var snapshot = db.LeerSnapshot(PortalClient.Version, responde);
                    var r = await portal.EnviarSnapshotAsync(snapshot);
                    estado.UltimoSnapshot = DateTime.Now;
                    estado.UltimaConexion = DateTime.Now;
                    estado.ResumenSnapshot = $"{snapshot.Personas.Count} personas, {snapshot.Personas.Sum(p => p.Permisos.Count)} permisos" +
                                             (r?.Personas is int n ? $"; el portal guardó {n}" : "");
                    proximoSnapshot = DateTime.Now + IntervaloSnapshot;
                }
                catch (Exception ex)
                {
                    estado.UltimoError = "Snapshot: " + ex.Message;
                    proximoSnapshot = DateTime.Now + ReintentoSnapshot;
                }
            }

            try
            {
                // Results that could not be posted last time go first.
                foreach (var (id, pendiente) in resultadosSinEnviar.ToList())
                {
                    await portal.EnviarResultadoAsync(pendiente);
                    resultadosSinEnviar.Remove(id);
                }

                var cambios = await portal.ObtenerCambiosAsync();
                estado.UltimaConexion = DateTime.Now;
                foreach (var cambio in cambios)
                {
                    if (resultadosSinEnviar.TryGetValue(cambio.Id, out var yaHecho))
                    {
                        await portal.EnviarResultadoAsync(yaHecho);
                        resultadosSinEnviar.Remove(cambio.Id);
                        continue;
                    }
                    var etiqueta = $"{cambio.Tipo} tarjeta {cambio.Datos?.Tarjeta} ({cambio.CreadoPor})";
                    var resultado = await aplicador.AplicarAsync(cambio);
                    if (resultado.Estado == EstadoAplicacion.Pendiente)
                    {
                        if (avisadosPendientes.Add(cambio.Id + resultado.Detalle))
                            estado.Registrar($"[pendiente] {etiqueta}: {resultado.Detalle}", DateTime.Now);
                        continue;
                    }
                    var paraPortal = resultado.ParaPortal(cambio.Id)!;
                    estado.Registrar(resultado.Estado == EstadoAplicacion.Aplicado
                        ? $"[✓] {etiqueta}"
                        : $"[x] {etiqueta}: {resultado.Error}", DateTime.Now);
                    try
                    {
                        await portal.EnviarResultadoAsync(paraPortal);
                    }
                    catch
                    {
                        resultadosSinEnviar[cambio.Id] = paraPortal;
                        throw;
                    }
                }
            }
            catch (Exception ex)
            {
                estado.UltimoError = "Portal: " + ex.Message;
            }

            Monitor.Mostrar(Monitor.Dibujar(estado));
            await Task.Delay(IntervaloCambios);
        }
    }

    private static void AvisarSerialesFaltantes(Config cfg, Catalogo catalogo, Action<string> avisar)
    {
        var faltan = cfg.ControladorasSn.Where(sn => catalogo.Controladoras.All(c => c.Sn != sn)).ToList();
        if (faltan.Count > 0)
            avisar($"Estas controladoras de CONTROLADORAS_SN no existen en N3000: {string.Join(", ", faltan)}");
    }

    // ---------------------------------------------------------------- probe

    /// <summary>Strictly read-only: DB reads plus 0x20 and 0x5A on each managed controller.</summary>
    private static async Task<int> Probar(uint tarjeta)
    {
        var cfg = Config.Cargar(requierePortal: false);
        var db = new N3000Db(cfg.MdbPath, cfg.DbPassword, cfg.ControladorasSn);
        var wg = new WgClient(cfg.ControladorasSn);
        Console.WriteLine(Monitor.Titulo);
        Console.WriteLine($"Prueba de solo lectura - tarjeta {tarjeta}");
        Console.WriteLine($"Base de datos: {cfg.MdbPath}");
        Console.WriteLine();

        var catalogo = db.LeerCatalogo();
        AvisarSerialesFaltantes(cfg, catalogo, m => Console.WriteLine("AVISO: " + m));

        var consumidor = db.BuscarPorTarjeta(tarjeta);
        var privilegios = consumidor is null ? [] : db.LeerPrivilegios(consumidor.Id);
        if (consumidor is null)
        {
            Console.WriteLine("N3000: la tarjeta no existe en t_b_Consumer.");
        }
        else
        {
            var nombresPuertas = db.NombresDePuertas();
            Console.WriteLine($"N3000: {consumidor.Nombre}  (f_ConsumerID {consumidor.Id}, f_ConsumerNO {consumidor.ConsumerNo})");
            Console.WriteLine($"  Tarjeta {consumidor.Tarjeta}, grupo {catalogo.Grupos.GetValueOrDefault(consumidor.GrupoId, consumidor.GrupoId.ToString(CultureInfo.InvariantCulture))}, " +
                              $"vigencia {consumidor.Desde:yyyy-MM-dd HH:mm} a {consumidor.Hasta:yyyy-MM-dd HH:mm}, PIN {consumidor.Pin}");
            var gestionados = privilegios.Where(p => catalogo.PuertaGestionada(p.PuertaId) is not null).ToList();
            var otros = privilegios.Where(p => catalogo.PuertaGestionada(p.PuertaId) is null).ToList();
            Console.WriteLine($"  Puertas gestionadas ({gestionados.Count}): " +
                              (gestionados.Count == 0 ? "ninguna" : string.Join(", ", gestionados.Select(p => $"{nombresPuertas.GetValueOrDefault(p.PuertaId)} (franja {p.FranjaId})"))));
            Console.WriteLine($"  Puertas en controladoras no gestionadas ({otros.Count}): " +
                              (otros.Count == 0 ? "ninguna" : string.Join(", ", otros.Select(p => nombresPuertas.GetValueOrDefault(p.PuertaId, $"#{p.PuertaId}")))));
        }

        foreach (var c in catalogo.Controladoras)
        {
            Console.WriteLine();
            Console.WriteLine($"--- Controladora {c.N3kId} (NO {c.Numero}, SN {c.Sn}) {c.Ip}:{c.Puerto} - {catalogo.NombreControladora(c.N3kId)}");
            try
            {
                var e = await wg.EstadoAsync(c.Destino);
                Console.WriteLine("0x20 estado - solicitud:");
                Console.WriteLine(Sangrar(WgProtocol.Hex(e.Solicitud)));
                Console.WriteLine("0x20 estado - respuesta:");
                Console.WriteLine(Sangrar(WgProtocol.Hex(e.Respuesta.Paquete)));
                Console.WriteLine("  " + WgProtocol.DescribirEstado(e.Respuesta));
            }
            catch (Exception ex)
            {
                Console.WriteLine("0x20 estado: " + ex.Message);
            }
            try
            {
                var q = await wg.ConsultarPermisoCrudoAsync(c.Destino, tarjeta);
                Console.WriteLine("0x5A consultar tarjeta - solicitud:");
                Console.WriteLine(Sangrar(WgProtocol.Hex(q.Solicitud)));
                Console.WriteLine("0x5A consultar tarjeta - respuesta:");
                Console.WriteLine(Sangrar(WgProtocol.Hex(q.Respuesta.Paquete)));
                var p = WgProtocol.LeerPermiso(q.Respuesta);
                Console.WriteLine(p is null
                    ? "  La controladora no tiene esta tarjeta."
                    : $"  Tarjeta {p.Tarjeta}, desde {p.Desde:yyyy-MM-dd}, hasta {p.Hasta:yyyy-MM-dd}, puertas {p.PuertasTexto}, clave {p.Pin}");
                var esperado = new byte[4];
                foreach (var puerta in catalogo.PuertasDe(c.N3kId))
                {
                    var priv = privilegios.FirstOrDefault(x => x.PuertaId == puerta.N3kId);
                    if (priv is not null && puerta.Numero is >= 1 and <= 4) esperado[puerta.Numero - 1] = (byte)Math.Clamp(priv.FranjaId, 0, 254);
                }
                Console.WriteLine($"  Según N3000 debería tener: puertas {Perfil.Texto(esperado)}");
            }
            catch (Exception ex)
            {
                Console.WriteLine("0x5A consultar tarjeta: " + ex.Message);
            }
        }
        Console.WriteLine();
        Console.WriteLine("Fin de la prueba. No se escribió nada en N3000 ni en las controladoras.");
        return 0;
    }

    private static string Sangrar(string texto) => "    " + texto.Replace("\n", "\n    ");

    /// <summary>Strictly read-only: SNMP GET/GETNEXT to one printer; prints the raw values and the parsed reading.</summary>
    private static async Task<int> ProbarImpresora(string ip, string comunidad)
    {
        Console.WriteLine(Monitor.Titulo);
        Console.WriteLine($"Prueba de solo lectura de impresora (SNMP v2c GET/GETNEXT) - {ip}, comunidad \"{comunidad}\"");
        Console.WriteLine();
        using var cliente = new SnmpCliente(ip, comunidad);
        var registro = new RegistroSnmp(cliente);
        var reloj = System.Diagnostics.Stopwatch.StartNew();
        var lectura = await LectorImpresora.LeerAsync(registro, "prueba", ip);
        Console.WriteLine($"Valores SNMP recibidos ({registro.Vistos.Count}, {reloj.Elapsed.TotalSeconds:0.0} s):");
        Console.WriteLine(registro.Vistos.Count == 0 ? "  (ninguno)" : Sangrar(VolcadoSnmp.Formatear(registro.Vistos)));
        Console.WriteLine();
        Console.WriteLine("Lectura que se enviaría al portal:");
        var opciones = new System.Text.Json.JsonSerializerOptions(PortalClient.Json)
        {
            WriteIndented = true,
            Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };
        Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(lectura, opciones));
        Console.WriteLine();
        Console.WriteLine("Fin de la prueba. No se escribió nada en la impresora.");
        return lectura.Ok ? 0 : 2;
    }

    // ------------------------------------------------------------- snapshot

    /// <summary>Reads the snapshot (read-only, no controller traffic), prints counts and posts it.</summary>
    private static async Task<int> SnapshotUnaVez()
    {
        var cfg = Config.Cargar();
        var db = new N3000Db(cfg.MdbPath, cfg.DbPassword, cfg.ControladorasSn);
        var reloj = System.Diagnostics.Stopwatch.StartNew();
        var snapshot = db.LeerSnapshot(PortalClient.Version);
        Console.WriteLine(Monitor.Titulo);
        Console.WriteLine($"Snapshot leído en {reloj.Elapsed.TotalSeconds:0.0} s:");
        Console.WriteLine($"  Controladoras: {snapshot.Controladoras.Count}");
        Console.WriteLine($"  Puertas:       {snapshot.Puertas.Count}");
        Console.WriteLine($"  Franjas:       {snapshot.Franjas.Count}");
        Console.WriteLine($"  Grupos:        {snapshot.Grupos.Count}");
        Console.WriteLine($"  Personas:      {snapshot.Personas.Count}");
        Console.WriteLine($"  Permisos:      {snapshot.Personas.Sum(p => p.Permisos.Count)}");
        var catalogo = db.LeerCatalogo();
        AvisarSerialesFaltantes(cfg, catalogo, m => Console.WriteLine("AVISO: " + m));
        try
        {
            using var portal = new PortalClient(cfg.PortalUrl, cfg.Secret);
            var r = await portal.EnviarSnapshotAsync(snapshot);
            Console.WriteLine($"Enviado al portal: {(r?.Ok == true ? "ok" : "respuesta inesperada")}{(r?.Personas is int n ? $", {n} personas" : "")}");
            return 0;
        }
        catch (Exception ex)
        {
            Console.WriteLine("No se pudo enviar al portal: " + ex.Message);
            return 2;
        }
    }

    // -------------------------------------------------------------- startup

    /// <summary>
    /// Puts a small launcher in the user's Startup folder that starts the exe
    /// from its own folder (so its .env next to it is found).
    /// </summary>
    private static int InstalarInicio()
    {
        var exe = Environment.ProcessPath ?? throw new InvalidOperationException("No se pudo determinar la ruta del programa.");
        var carpeta = Path.GetDirectoryName(exe)!;
        if (!File.Exists(Path.Combine(carpeta, Config.ArchivoEnv)))
            Console.WriteLine($"AVISO: no hay archivo {Config.ArchivoEnv} en {carpeta}; créelo antes de reiniciar.");
        var inicio = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
        if (!Directory.Exists(inicio)) Directory.CreateDirectory(inicio);
        var lanzador = Path.Combine(inicio, "Agente de Control de Acceso.cmd");
        File.WriteAllText(lanzador,
            "@echo off\r\n" +
            $"cd /d \"{carpeta}\"\r\n" +
            $"start \"Agente de Control de Acceso\" \"{exe}\"\r\n",
            Encoding.Default);
        Console.WriteLine($"Instalado: {lanzador}");
        Console.WriteLine("El agente se iniciará automáticamente la próxima vez que Windows inicie sesión.");
        return 0;
    }
}
