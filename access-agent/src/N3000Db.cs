using System.Data;
using System.Data.OleDb;
using System.Globalization;
using System.Text.RegularExpressions;

namespace AccessAgent;

/// <summary>A row of t_b_Consumer.</summary>
public sealed record Consumidor(int Id, string ConsumerNo, string Nombre, long? Tarjeta, int GrupoId, DateTime Desde, DateTime Hasta, int Pin);

/// <summary>A row of t_d_Privilege (any controller).</summary>
public sealed record PrivilegioN3k(int ControladoraId, int PuertaId, int PuertaNumero, int FranjaId);

/// <summary>What one applied change left in N3000.</summary>
public sealed record ResultadoEscritura(
    Consumidor Consumidor,
    PersonaContrato Persona,
    IReadOnlyList<PlanControladora> Plan,
    string Bitacora,
    int NoGestionadosQuitados);

/// <summary>The Jet database was locked or busy; the change stays pending and is retried.</summary>
public sealed class N3000OcupadaException(string mensaje, Exception interna) : Exception(mensaje, interna);

/// <summary>
/// Access to N3000's iCCard3000.mdb through Jet 4.0 OLE DB (32-bit), in shared
/// mode because N3000 keeps the database open. Reads use read-only
/// connections; each change is written in one Jet transaction.
/// </summary>
public sealed class N3000Db
{
    public const string UsuarioBitacora = "Agente Portal";
    public const string PrefijoGrupoColaboradores = "COLABORADORES";
    public const int PinPorDefecto = 345678;
    public static readonly DateTime FinVigencia = new(2099, 12, 31, 23, 59, 0);
    public const int RespaldosAConservar = 3;

    private readonly string _mdb;
    private readonly string _password;
    private readonly HashSet<uint> _snGestionadas;
    private readonly Func<DateTime> _reloj;

    public N3000Db(string mdbPath, string password, IEnumerable<uint> snGestionadas, Func<DateTime>? reloj = null)
    {
        _mdb = mdbPath;
        _password = password;
        _snGestionadas = [.. snGestionadas];
        _reloj = reloj ?? (() => DateTime.Now);
    }

    public string RutaMdb => _mdb;

    public static string CadenaConexion(string mdb, string password, bool soloLectura) =>
        "Provider=Microsoft.Jet.OLEDB.4.0;" +
        $"Data Source={mdb};" +
        (soloLectura ? "Mode=Read;" : "Mode=Share Deny None;") +
        // No pooling: a pooled connection would keep the .mdb open after Close.
        "OLE DB Services=-4;" +
        $"Jet OLEDB:Database Password={password};";

    private OleDbConnection Abrir(bool soloLectura)
    {
        if (!File.Exists(_mdb)) throw new FileNotFoundException($"No se encontró la base de datos de N3000: {_mdb}");
        var cn = new OleDbConnection(CadenaConexion(_mdb, _password, soloLectura));
        try
        {
            cn.Open();
        }
        catch (OleDbException ex) when (EsBloqueo(ex))
        {
            cn.Dispose();
            throw new N3000OcupadaException("La base de datos de N3000 está bloqueada en este momento.", ex);
        }
        catch
        {
            cn.Dispose();
            throw;
        }
        return cn;
    }

    // ---------------------------------------------------------------- reads

    public Catalogo LeerCatalogo()
    {
        using var cn = Abrir(soloLectura: true);
        return LeerCatalogo(cn, null);
    }

    private Catalogo LeerCatalogo(OleDbConnection cn, OleDbTransaction? tx)
    {
        var zonas = new Dictionary<int, string>();
        foreach (var r in Filas(cn, tx, "SELECT f_ZoneID, f_ZoneName FROM t_b_Controller_Zone"))
            zonas[Entero(r[0])] = Texto(r[1]);

        var controladoras = new List<Controladora>();
        foreach (var r in Filas(cn, tx, "SELECT f_ControllerID, f_ControllerNO, f_ControllerSN, f_IP, f_PORT, f_ZoneID FROM t_b_Controller ORDER BY f_ControllerID"))
        {
            var sn = (uint)Convert.ToInt64(r[2], CultureInfo.InvariantCulture);
            if (!_snGestionadas.Contains(sn)) continue;
            if (controladoras.Any(c => c.Sn == sn)) continue;
            var puerto = Entero(r[4]);
            controladoras.Add(new Controladora(Entero(r[0]), Entero(r[1]), sn, Texto(r[3]).Trim(),
                puerto > 0 ? puerto : WgProtocol.PuertoPorDefecto, zonas.GetValueOrDefault(Entero(r[5]))));
        }

        var ids = controladoras.Select(c => c.N3kId).ToHashSet();
        var puertas = new List<Puerta>();
        foreach (var r in Filas(cn, tx, "SELECT f_DoorID, f_ControllerID, f_DoorNO, f_DoorName, f_DoorEnabled FROM t_b_Door ORDER BY f_ControllerID, f_DoorNO"))
        {
            var controladora = Entero(r[1]);
            if (!ids.Contains(controladora)) continue;
            puertas.Add(new Puerta(Entero(r[0]), controladora, Entero(r[2]), Texto(r[3]), Entero(r[4]) != 0));
        }

        var franjas = new SortedDictionary<int, string> { [Planificador.FranjaSiempre] = "Cualquier hora" };
        foreach (var r in Filas(cn, tx, "SELECT f_ControlSegID, f_ControlSegName FROM t_b_ControlSeg"))
        {
            if (r[0] is DBNull) continue;
            var id = Entero(r[0]);
            if (id == Planificador.FranjaSiempre) continue;
            var nombre = Texto(r[1]).Trim();
            franjas[id] = nombre.Length > 0 ? nombre : $"Franja {id}";
        }

        var grupos = new SortedDictionary<int, string>();
        foreach (var r in Filas(cn, tx, "SELECT f_GroupID, f_GroupName FROM t_b_Group"))
            grupos[Entero(r[0])] = Texto(r[1]).Trim();

        return new Catalogo { Controladoras = controladoras, Puertas = puertas, Franjas = franjas, Grupos = grupos };
    }

    /// <summary>Read-only snapshot for the portal (only the managed controllers, doors and people in scope).</summary>
    public SnapshotAgente LeerSnapshot(string version, IReadOnlyDictionary<int, bool>? responde = null)
    {
        using var cn = Abrir(soloLectura: true);
        var cat = LeerCatalogo(cn, null);

        var snapshot = new SnapshotAgente
        {
            Version = version,
            Controladoras = [.. cat.Controladoras.Select(c => new ControladoraContrato
            {
                N3kId = c.N3kId,
                Numero = c.Numero,
                Sn = c.Sn,
                Ip = c.Ip,
                Zona = c.Zona,
                Responde = responde is not null && responde.TryGetValue(c.N3kId, out var r) && r,
            })],
            Puertas = [.. cat.Puertas.Select(p => new PuertaContrato
            {
                N3kId = p.N3kId,
                ControladoraId = p.ControladoraId,
                Numero = p.Numero,
                Nombre = p.Nombre,
                Habilitada = p.Habilitada,
            })],
            Franjas = [.. cat.Franjas.Select(f => new CatalogoContrato { N3kId = f.Key, Nombre = f.Value })],
            Grupos = [.. cat.Grupos.Select(g => new CatalogoContrato { N3kId = g.Key, Nombre = g.Value })],
        };

        var permisos = new Dictionary<int, List<PermisoPuerta>>();
        if (cat.Controladoras.Count > 0)
        {
            var puertasIds = cat.Puertas.Select(p => p.N3kId).ToHashSet();
            var sql = "SELECT f_ConsumerID, f_DoorID, f_ControlSegID FROM t_d_Privilege WHERE f_ControllerID IN (" +
                      string.Join(",", cat.IdsControladoras) + ")";
            foreach (var r in Filas(cn, null, sql))
            {
                var puerta = Entero(r[1]);
                if (!puertasIds.Contains(puerta)) continue;
                var persona = Entero(r[0]);
                if (!permisos.TryGetValue(persona, out var lista)) permisos[persona] = lista = [];
                if (lista.Any(p => p.PuertaId == puerta)) continue; // one row per (person, door)
                lista.Add(new PermisoPuerta(puerta, r[2] is DBNull ? Planificador.FranjaSiempre : Entero(r[2])));
            }
        }

        var gruposColaboradores = cat.Grupos
            .Where(g => g.Value.StartsWith(PrefijoGrupoColaboradores, StringComparison.OrdinalIgnoreCase))
            .Select(g => g.Key).ToHashSet();

        foreach (var c in LeerConsumidores(cn, null, ""))
        {
            var tienePuertas = permisos.TryGetValue(c.Id, out var suyos);
            if (!tienePuertas && !gruposColaboradores.Contains(c.GrupoId)) continue;
            snapshot.Personas.Add(AContrato(c, suyos ?? [], cat));
        }
        return snapshot;
    }

    public Consumidor? BuscarConsumidor(int consumerId)
    {
        using var cn = Abrir(soloLectura: true);
        return LeerConsumidores(cn, null, " WHERE f_ConsumerID = ?", Parametro(consumerId)).FirstOrDefault();
    }

    public Consumidor? BuscarPorTarjeta(long tarjeta)
    {
        using var cn = Abrir(soloLectura: true);
        return BuscarPorTarjeta(cn, null, tarjeta);
    }

    private static Consumidor? BuscarPorTarjeta(OleDbConnection cn, OleDbTransaction? tx, long tarjeta) =>
        LeerConsumidores(cn, tx, " WHERE f_CardNO = ?", ParametroTarjeta(tarjeta)).FirstOrDefault();

    public IReadOnlyList<PrivilegioN3k> LeerPrivilegios(int consumerId)
    {
        using var cn = Abrir(soloLectura: true);
        return LeerPrivilegios(cn, null, consumerId);
    }

    private static List<PrivilegioN3k> LeerPrivilegios(OleDbConnection cn, OleDbTransaction? tx, int consumerId) =>
        [.. Filas(cn, tx, "SELECT f_ControllerID, f_DoorID, f_DoorNO, f_ControlSegID FROM t_d_Privilege WHERE f_ConsumerID = ?", Parametro(consumerId))
            .Select(r => new PrivilegioN3k(Entero(r[0]), Entero(r[1]), Entero(r[2]), r[3] is DBNull ? 1 : Entero(r[3])))];

    /// <summary>Door names of t_b_Door by id (any controller), for the probe output.</summary>
    public IReadOnlyDictionary<int, string> NombresDePuertas()
    {
        using var cn = Abrir(soloLectura: true);
        return Filas(cn, null, "SELECT f_DoorID, f_DoorName FROM t_b_Door").ToDictionary(r => Entero(r[0]), r => Texto(r[1]));
    }

    /// <summary>True when a t_s_wglog line of this agent already mentions this change id (retry of an applied "nueva").</summary>
    public bool CambioYaRegistrado(string cambioId)
    {
        using var cn = Abrir(soloLectura: true);
        return Filas(cn, null, "SELECT TOP 1 f_RecID FROM t_s_wglog WHERE f_UserName = ? AND f_EventDesc LIKE ?",
            Parametro(UsuarioBitacora), new OleDbParameter { OleDbType = OleDbType.LongVarWChar, Value = $"%cambio {cambioId}%" }).Any();
    }

    public PersonaContrato? LeerPersona(int consumerId)
    {
        using var cn = Abrir(soloLectura: true);
        var cat = LeerCatalogo(cn, null);
        var c = LeerConsumidores(cn, null, " WHERE f_ConsumerID = ?", Parametro(consumerId)).FirstOrDefault();
        return c is null ? null : AContrato(c, PermisosGestionados(LeerPrivilegios(cn, null, consumerId), cat), cat);
    }

    // --------------------------------------------------------------- writes

    /// <summary>
    /// Applies a validated change in one Jet transaction: the consumer (for
    /// "nueva"), exactly the listed managed doors, removal of this consumer's
    /// privileges on non-managed controllers, and one t_s_wglog line. The
    /// controller plan is computed inside the transaction (from the
    /// privileges after the write) so the log line can describe it.
    /// </summary>
    /// <param name="consumidorExistente">For "nueva" retries: the consumer the first attempt already created.</param>
    public ResultadoEscritura Aplicar(
        CambioPortal cambio,
        Catalogo catalogo,
        Func<Consumidor, IReadOnlyList<PermisoGestionado>, IReadOnlyList<PlanControladora>> planificar,
        int? consumidorExistente = null)
    {
        Planificador.Validar(cambio, catalogo);
        if (catalogo.Controladoras.Count == 0)
            throw new CambioRechazadoException("Ninguna controladora de CONTROLADORAS_SN existe en N3000.");
        var d = cambio.Datos;

        using var cn = Abrir(soloLectura: false);
        using var tx = cn.BeginTransaction();
        try
        {
            Consumidor consumidor;
            var reintentoNueva = false;
            if (cambio.Tipo == TiposCambio.Nueva && consumidorExistente is null)
            {
                var existente = BuscarPorTarjeta(cn, tx, d.Tarjeta);
                if (existente is not null)
                    throw new CambioRechazadoException($"La tarjeta ya existe en N3000 ({existente.Nombre}).");
                consumidor = InsertarConsumidor(cn, tx, d, _reloj().Date);
            }
            else
            {
                var id = consumidorExistente ?? d.PersonaId!.Value;
                reintentoNueva = consumidorExistente is not null;
                consumidor = LeerConsumidores(cn, tx, " WHERE f_ConsumerID = ?", Parametro(id)).FirstOrDefault()
                    ?? throw new CambioRechazadoException($"La persona {id} no existe en N3000.");
                if (consumidor.Tarjeta != d.Tarjeta)
                    throw new CambioRechazadoException($"La tarjeta {d.Tarjeta} no coincide con la de la persona en N3000 ({consumidor.Tarjeta?.ToString() ?? "sin tarjeta"}).");
            }

            foreach (var a in d.AgregarLista)
            {
                var puerta = catalogo.PuertaGestionada(a.PuertaId)!;
                var actualizadas = Ejecutar(cn, tx,
                    "UPDATE t_d_Privilege SET f_ControlSegID = ? WHERE f_ConsumerID = ? AND f_DoorID = ? AND f_ControllerID = ?",
                    Parametro(a.FranjaId), Parametro(consumidor.Id), Parametro(puerta.N3kId), Parametro(puerta.ControladoraId));
                if (actualizadas == 0)
                {
                    Ejecutar(cn, tx,
                        "INSERT INTO t_d_Privilege (f_ControllerID, f_DoorID, f_ControlSegID, f_ConsumerID, f_DoorNO) VALUES (?, ?, ?, ?, ?)",
                        Parametro(puerta.ControladoraId), Parametro(puerta.N3kId), Parametro(a.FranjaId), Parametro(consumidor.Id),
                        new OleDbParameter { OleDbType = OleDbType.UnsignedTinyInt, Value = (byte)puerta.Numero });
                }
            }

            foreach (var q in d.QuitarLista)
            {
                var puerta = catalogo.PuertaGestionada(q)!;
                Ejecutar(cn, tx, "DELETE FROM t_d_Privilege WHERE f_ConsumerID = ? AND f_DoorID = ? AND f_ControllerID = ?",
                    Parametro(consumidor.Id), Parametro(puerta.N3kId), Parametro(puerta.ControladoraId));
            }

            // This consumer only: privileges on controllers outside the allowlist (DB only, nothing is sent to them).
            var noGestionados = Ejecutar(cn, tx,
                "DELETE FROM t_d_Privilege WHERE f_ConsumerID = ? AND f_ControllerID NOT IN (" + string.Join(",", catalogo.IdsControladoras) + ")",
                Parametro(consumidor.Id));

            var despues = PermisosGestionados(LeerPrivilegios(cn, tx, consumidor.Id), catalogo);
            var plan = planificar(consumidor, [.. despues.Select(p => new PermisoGestionado(p.PuertaId, p.FranjaId))]);

            var bitacora = TextoBitacora(cambio, catalogo, plan, noGestionados, reintentoNueva);
            Ejecutar(cn, tx,
                "INSERT INTO t_s_wglog (f_EventType, f_EventDesc, f_UserID, f_UserName, f_LogDateTime) VALUES (?, ?, ?, ?, ?)",
                Parametro("Information"),
                new OleDbParameter { OleDbType = OleDbType.LongVarWChar, Value = bitacora },
                Parametro(0),
                Parametro(UsuarioBitacora),
                new OleDbParameter { OleDbType = OleDbType.Date, Value = SinMilisegundos(_reloj()) });

            tx.Commit();
            return new ResultadoEscritura(consumidor, AContrato(consumidor, despues, catalogo), plan, bitacora, noGestionados);
        }
        catch (OleDbException ex) when (EsBloqueo(ex))
        {
            IntentarDeshacer(tx);
            throw new N3000OcupadaException("La base de datos de N3000 está bloqueada; se reintentará.", ex);
        }
        catch
        {
            IntentarDeshacer(tx);
            throw;
        }
    }

    public static string TextoBitacora(CambioPortal cambio, Catalogo catalogo, IReadOnlyList<PlanControladora> plan, int noGestionados, bool reintento = false)
    {
        var d = cambio.Datos;
        string Nombres(IEnumerable<int> ids) => string.Join(", ", ids.Select(id => catalogo.PuertaGestionada(id)?.Nombre ?? $"#{id}"));
        var autor = string.IsNullOrWhiteSpace(cambio.CreadoPor) ? "portal" : cambio.CreadoPor.Trim();
        var texto = $"Agente Portal: {cambio.Tipo}{(reintento ? " (reintento)" : "")} tarjeta {d.Tarjeta} por {autor}: " +
                    $"+[{Nombres(d.AgregarLista.Select(a => a.PuertaId))}] -[{Nombres(d.QuitarLista)}]";
        if (noGestionados > 0) texto += $"; quitados {noGestionados} permisos en controladoras no gestionadas";
        foreach (var p in plan) texto += "; " + Planificador.Describir(p, catalogo);
        return texto + $"; cambio {cambio.Id}";
    }

    private static Consumidor InsertarConsumidor(OleDbConnection cn, OleDbTransaction tx, DatosCambio d, DateTime hoy)
    {
        var siguiente = SiguienteConsumerNo(Filas(cn, tx, "SELECT f_ConsumerNO FROM t_b_Consumer WHERE f_ConsumerNO LIKE '________________'")
            .Select(r => Texto(r[0])));
        var nombre = d.Nombre!.Trim();
        if (nombre.Length > 50) nombre = nombre[..50];

        Ejecutar(cn, tx,
            "INSERT INTO t_b_Consumer (f_ConsumerNO, f_ConsumerName, f_CardNO, f_GroupID, f_AttendEnabled, f_ShiftEnabled, f_DoorEnabled, f_BeginYMD, f_EndYMD, f_PIN, f_PrivilegeTypeID) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            Parametro(siguiente),
            Parametro(nombre),
            ParametroTarjeta(d.Tarjeta),
            Parametro(d.GrupoId!.Value),
            Byte(1), Byte(0), Byte(1),
            new OleDbParameter { OleDbType = OleDbType.Date, Value = hoy },
            new OleDbParameter { OleDbType = OleDbType.Date, Value = FinVigencia },
            Parametro(PinPorDefecto),
            Parametro(0));

        var id = Entero(Escalar(cn, tx, "SELECT @@IDENTITY"));
        Ejecutar(cn, tx, "INSERT INTO t_b_Consumer_Other (f_ConsumerID) VALUES (?)", Parametro(id));
        return new Consumidor(id, siguiente, nombre, d.Tarjeta, d.GrupoId.Value, hoy, FinVigencia, PinPorDefecto);
    }

    /// <summary>Max over the 16-digit numeric f_ConsumerNO values, plus one, as 16 digits.</summary>
    public static string SiguienteConsumerNo(IEnumerable<string> existentes)
    {
        long max = 0;
        foreach (var no in existentes)
        {
            var t = no.Trim();
            if (t.Length == 16 && t.All(char.IsAsciiDigit) && long.TryParse(t, out var n) && n > max) max = n;
        }
        if (max == 0) max = 5000500050000000;
        var siguiente = max + 1;
        if (siguiente > 9999999999999999) throw new CambioRechazadoException("Se agotó la numeración de 16 dígitos de f_ConsumerNO.");
        return siguiente.ToString("D16", CultureInfo.InvariantCulture);
    }

    // -------------------------------------------------------------- backup

    /// <summary>
    /// Before the first write of the day: copies the .mdb to
    /// BACKUP\agente-YYYYMMDD.mdb next to it and keeps the last 3 agente-*.mdb.
    /// Returns the new file, or null when today's copy already exists.
    /// </summary>
    public string? RespaldarSiHaceFalta()
    {
        var carpeta = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(_mdb))!, "BACKUP");
        Directory.CreateDirectory(carpeta);
        var destino = Path.Combine(carpeta, $"agente-{_reloj():yyyyMMdd}.mdb");
        string? creado = null;
        if (!File.Exists(destino))
        {
            var temporal = destino + ".tmp";
            // N3000 keeps the file open for writing, so share read/write while copying.
            using (var origen = new FileStream(_mdb, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var copia = new FileStream(temporal, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                origen.CopyTo(copia, 1 << 20);
            }
            File.Move(temporal, destino, overwrite: true);
            creado = destino;
        }
        RotarRespaldos(carpeta);
        return creado;
    }

    private static readonly Regex PatronRespaldo = new(@"^agente-\d{8}\.mdb$", RegexOptions.IgnoreCase);

    public static void RotarRespaldos(string carpeta)
    {
        var viejos = Directory.GetFiles(carpeta, "agente-*.mdb")
            .Where(f => PatronRespaldo.IsMatch(Path.GetFileName(f)))
            .OrderByDescending(f => Path.GetFileName(f), StringComparer.OrdinalIgnoreCase)
            .Skip(RespaldosAConservar);
        foreach (var f in viejos) File.Delete(f);
    }

    // ------------------------------------------------------------- helpers

    private static List<PermisoPuerta> PermisosGestionados(IEnumerable<PrivilegioN3k> privilegios, Catalogo cat)
    {
        var lista = new List<PermisoPuerta>();
        foreach (var p in privilegios)
        {
            if (cat.PuertaGestionada(p.PuertaId) is null) continue;
            if (lista.Any(x => x.PuertaId == p.PuertaId)) continue;
            lista.Add(new PermisoPuerta(p.PuertaId, p.FranjaId));
        }
        return [.. lista.OrderBy(p => p.PuertaId)];
    }

    private static PersonaContrato AContrato(Consumidor c, List<PermisoPuerta> permisos, Catalogo cat) => new()
    {
        N3kId = c.Id,
        ConsumerNo = string.IsNullOrWhiteSpace(c.ConsumerNo) ? null : c.ConsumerNo,
        Nombre = c.Nombre,
        Tarjeta = c.Tarjeta is > 0 ? c.Tarjeta : null,
        GrupoId = cat.Grupos.ContainsKey(c.GrupoId) ? c.GrupoId : null,
        VigenteDesde = c.Desde.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        VigenteHasta = c.Hasta.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        Permisos = [.. permisos.OrderBy(p => p.PuertaId)],
    };

    private static IEnumerable<Consumidor> LeerConsumidores(OleDbConnection cn, OleDbTransaction? tx, string filtro, params OleDbParameter[] parametros) =>
        Filas(cn, tx, "SELECT f_ConsumerID, f_ConsumerNO, f_ConsumerName, f_CardNO, f_GroupID, f_BeginYMD, f_EndYMD, f_PIN FROM t_b_Consumer" + filtro, parametros)
            .Select(r => new Consumidor(
                Entero(r[0]),
                Texto(r[1]).Trim(),
                Texto(r[2]).Trim(),
                r[3] is DBNull ? null : (long)Convert.ToDecimal(r[3], CultureInfo.InvariantCulture),
                r[4] is DBNull ? 0 : Entero(r[4]),
                r[5] is DBNull ? DateTime.MinValue : Convert.ToDateTime(r[5], CultureInfo.InvariantCulture),
                r[6] is DBNull ? DateTime.MinValue : Convert.ToDateTime(r[6], CultureInfo.InvariantCulture),
                r[7] is DBNull ? PinPorDefecto : Entero(r[7])))
            .ToList();

    private static List<object[]> Filas(OleDbConnection cn, OleDbTransaction? tx, string sql, params OleDbParameter[] parametros)
    {
        using var cmd = new OleDbCommand(sql, cn, tx);
        cmd.Parameters.AddRange(parametros);
        using var r = cmd.ExecuteReader();
        var filas = new List<object[]>();
        while (r.Read())
        {
            var fila = new object[r.FieldCount];
            r.GetValues(fila);
            filas.Add(fila);
        }
        return filas;
    }

    private static int Ejecutar(OleDbConnection cn, OleDbTransaction tx, string sql, params OleDbParameter[] parametros)
    {
        using var cmd = new OleDbCommand(sql, cn, tx);
        cmd.Parameters.AddRange(parametros);
        return cmd.ExecuteNonQuery();
    }

    private static object Escalar(OleDbConnection cn, OleDbTransaction tx, string sql)
    {
        using var cmd = new OleDbCommand(sql, cn, tx);
        return cmd.ExecuteScalar() ?? throw new InvalidOperationException("Sin resultado: " + sql);
    }

    private static OleDbParameter Parametro(int valor) => new() { OleDbType = OleDbType.Integer, Value = valor };
    private static OleDbParameter Parametro(string valor) => new() { OleDbType = OleDbType.VarWChar, Value = valor };
    private static OleDbParameter Byte(byte valor) => new() { OleDbType = OleDbType.UnsignedTinyInt, Value = valor };
    private static OleDbParameter ParametroTarjeta(long tarjeta) =>
        new() { OleDbType = OleDbType.Decimal, Precision = 20, Scale = 0, Value = (decimal)tarjeta };

    private static int Entero(object valor) => valor is DBNull ? 0 : Convert.ToInt32(valor, CultureInfo.InvariantCulture);
    private static string Texto(object valor) => valor is DBNull ? "" : Convert.ToString(valor, CultureInfo.InvariantCulture) ?? "";
    private static DateTime SinMilisegundos(DateTime t) => new(t.Year, t.Month, t.Day, t.Hour, t.Minute, t.Second);

    private static void IntentarDeshacer(OleDbTransaction tx)
    {
        try { tx.Rollback(); } catch { /* the connection may already be gone */ }
    }

    // Jet error numbers for "locked / in use / busy" (reported in SQLState).
    private static readonly HashSet<string> CodigosBloqueo =
        ["3006", "3008", "3009", "3027", "3045", "3050", "3051", "3186", "3187", "3188", "3189", "3197", "3202", "3211", "3212", "3218", "3260", "3261", "3262", "3624", "3734"];

    public static bool EsBloqueo(Exception ex)
    {
        if (ex is N3000OcupadaException) return true;
        if (ex is not OleDbException ole) return false;
        foreach (OleDbError e in ole.Errors)
            if (CodigosBloqueo.Contains(e.SQLState?.Trim() ?? "")) return true;
        var m = ole.Message.ToLowerInvariant();
        return m.Contains("locked") || m.Contains("bloquead") || m.Contains("already in use") || m.Contains("en uso")
               || m.Contains("could not lock") || m.Contains("no se pudo bloquear");
    }
}
