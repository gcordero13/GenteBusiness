using System.Data.OleDb;
using System.Reflection;

namespace AccessAgent.Tests;

/// <summary>
/// A tiny scratch N3000 database (same tables/columns as iCCard3000.mdb, only
/// what the agent uses) created with ADOX in a temp folder. The real database
/// is never written by the tests.
/// </summary>
public sealed class BaseDePrueba : IDisposable
{
    public const string Password = "clave-de-prueba";
    public static readonly uint[] SnGestionadas = [223181630, 223181853, 223303476, 225011114, 223206462];

    public string Carpeta { get; }
    public string Mdb { get; }

    private static readonly Lazy<string> Plantilla = new(CrearPlantilla, LazyThreadSafetyMode.ExecutionAndPublication);

    public BaseDePrueba()
    {
        Carpeta = Path.Combine(Path.GetTempPath(), "access-agent-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Carpeta);
        Mdb = Path.Combine(Carpeta, "iCCard3000.mdb");
        File.Copy(Plantilla.Value, Mdb);
    }

    public N3000Db Db(DateTime? ahora = null) =>
        new(Mdb, Password, SnGestionadas, ahora is null ? null : () => ahora.Value);

    public OleDbConnection Abrir()
    {
        var cn = new OleDbConnection(N3000Db.CadenaConexion(Mdb, Password, soloLectura: false));
        cn.Open();
        return cn;
    }

    public List<object[]> Consultar(string sql)
    {
        using var cn = Abrir();
        using var cmd = new OleDbCommand(sql, cn);
        using var r = cmd.ExecuteReader();
        var filas = new List<object[]>();
        while (r.Read())
        {
            var f = new object[r.FieldCount];
            r.GetValues(f);
            filas.Add(f);
        }
        return filas;
    }

    public object? Escalar(string sql)
    {
        using var cn = Abrir();
        using var cmd = new OleDbCommand(sql, cn);
        return cmd.ExecuteScalar();
    }

    /// <summary>(door id, segment id) of a consumer's privileges, sorted.</summary>
    public List<(int Puerta, int Franja)> Privilegios(int consumerId) =>
        [.. Consultar($"SELECT f_DoorID, f_ControlSegID FROM t_d_Privilege WHERE f_ConsumerID = {consumerId} ORDER BY f_DoorID")
            .Select(r => (Convert.ToInt32(r[0]), Convert.ToInt32(r[1])))];

    public int ContarFilas(string tabla, string where = "") => Convert.ToInt32(Escalar($"SELECT COUNT(*) FROM {tabla} {where}"));

    public void Dispose()
    {
        try { Directory.Delete(Carpeta, recursive: true); } catch { /* a leftover temp folder is harmless */ }
    }

    // ------------------------------------------------------------ template

    private static string CrearPlantilla()
    {
        var carpeta = Path.Combine(Path.GetTempPath(), "access-agent-tests");
        Directory.CreateDirectory(carpeta);
        var ruta = Path.Combine(carpeta, $"plantilla-{Guid.NewGuid():N}.mdb");
        AppDomain.CurrentDomain.ProcessExit += (_, _) =>
        {
            try { File.Delete(ruta); } catch { /* best effort */ }
        };

        var tipo = Type.GetTypeFromProgID("ADOX.Catalog") ?? throw new InvalidOperationException("ADOX.Catalog no está registrado (se necesita un proceso de 32 bits).");
        var catalogo = Activator.CreateInstance(tipo)!;
        var conexion = tipo.InvokeMember("Create", BindingFlags.InvokeMethod, null, catalogo,
            [$"Provider=Microsoft.Jet.OLEDB.4.0;Data Source={ruta};Jet OLEDB:Engine Type=5;Jet OLEDB:Database Password={Password};"]);
        conexion?.GetType().InvokeMember("Close", BindingFlags.InvokeMethod, null, conexion, null);
        System.Runtime.InteropServices.Marshal.FinalReleaseComObject(catalogo);

        using var cn = new OleDbConnection(N3000Db.CadenaConexion(ruta, Password, soloLectura: false));
        cn.Open();
        void Sql(string sql)
        {
            using var cmd = new OleDbCommand(sql, cn);
            cmd.ExecuteNonQuery();
        }

        Sql("CREATE TABLE t_b_Consumer (f_ConsumerID COUNTER CONSTRAINT PrimaryKey PRIMARY KEY, f_ConsumerNO TEXT(20) NOT NULL, f_ConsumerName TEXT(50), " +
            "f_CardNO DECIMAL(20,0) DEFAULT 0, f_GroupID INTEGER NOT NULL DEFAULT 0, f_AttendEnabled BYTE NOT NULL DEFAULT 1, f_ShiftEnabled BYTE NOT NULL DEFAULT 0, " +
            "f_DoorEnabled BYTE NOT NULL DEFAULT 1, f_BeginYMD DATETIME NOT NULL, f_EndYMD DATETIME NOT NULL, f_PIN INTEGER NOT NULL DEFAULT 345678, f_PrivilegeTypeID INTEGER NOT NULL DEFAULT 0)");
        Sql("CREATE UNIQUE INDEX f_ConsumerNO ON t_b_Consumer (f_ConsumerNO)");
        Sql("CREATE INDEX f_CardNO ON t_b_Consumer (f_CardNO)");
        Sql("CREATE TABLE t_b_Consumer_Other (f_ConsumerID INTEGER NOT NULL DEFAULT 0, f_Note MEMO, f_WorkNo TEXT(50), f_Mobile TEXT(50))");
        Sql("CREATE TABLE t_b_Group (f_GroupID COUNTER CONSTRAINT PrimaryKey PRIMARY KEY, f_GroupName TEXT(255) NOT NULL, f_GroupNO INTEGER NOT NULL DEFAULT 0)");
        Sql("CREATE TABLE t_b_Controller_Zone (f_ZoneID COUNTER CONSTRAINT PrimaryKey PRIMARY KEY, f_ZoneName TEXT(255) NOT NULL, f_ZoneNO INTEGER NOT NULL DEFAULT 0)");
        Sql("CREATE TABLE t_b_Controller (f_ControllerID COUNTER CONSTRAINT PrimaryKey PRIMARY KEY, f_ControllerNO INTEGER NOT NULL DEFAULT 0, f_ControllerSN INTEGER NOT NULL DEFAULT 0, " +
            "f_Enabled BYTE NOT NULL DEFAULT 1, f_IP TEXT(50), f_PORT INTEGER NOT NULL DEFAULT 60000, f_Note TEXT(50), f_ZoneID INTEGER NOT NULL DEFAULT 0)");
        Sql("CREATE TABLE t_b_Door (f_DoorID COUNTER CONSTRAINT PrimaryKey PRIMARY KEY, f_ControllerID INTEGER DEFAULT 0, f_DoorNO BYTE NOT NULL DEFAULT 1, " +
            "f_DoorName TEXT(50) NOT NULL, f_DoorControl INTEGER NOT NULL DEFAULT 3, f_DoorEnabled INTEGER NOT NULL DEFAULT 1)");
        Sql("CREATE TABLE t_b_ControlSeg (f_ControlSegID INTEGER, f_ControlSegName TEXT(50))");
        Sql("CREATE TABLE t_d_Privilege (f_ControllerID INTEGER NOT NULL DEFAULT 0, f_PrivilegeRecID COUNTER NOT NULL, f_DoorID INTEGER DEFAULT 0, " +
            "f_ControlSegID INTEGER DEFAULT 1, f_ConsumerID INTEGER DEFAULT 0, f_DoorNO BYTE DEFAULT 0, CONSTRAINT PrimaryKey PRIMARY KEY (f_ControllerID, f_PrivilegeRecID))");
        Sql("CREATE INDEX f_ControllerID ON t_d_Privilege (f_ConsumerID)");
        Sql("CREATE TABLE t_s_wglog (f_RecID COUNTER, f_EventType TEXT(50), f_EventDesc MEMO, f_UserID INTEGER DEFAULT 0, f_UserName TEXT(50), f_LogDateTime DATETIME)");

        // Zones and controllers: the 5 managed ones (real ids/SNs, documentation IPs) + 2 residential.
        Sql("INSERT INTO t_b_Controller_Zone (f_ZoneID, f_ZoneName, f_ZoneNO) VALUES (1, 'ACCESOS RESIDENTES\\Ciudad del Sol', 4)");
        Sql("INSERT INTO t_b_Controller_Zone (f_ZoneID, f_ZoneName, f_ZoneNO) VALUES (2, 'OFICINAS CORPORATIVAS\\SBC', 8)");
        Sql("INSERT INTO t_b_Controller_Zone (f_ZoneID, f_ZoneName, f_ZoneNO) VALUES (5, 'OFICINAS CORPORATIVAS\\ASI', 6)");
        Sql("INSERT INTO t_b_Controller_Zone (f_ZoneID, f_ZoneName, f_ZoneNO) VALUES (10, 'OFICINAS CORPORATIVAS\\PMO-CONTENEDOR', 7)");
        void Controladora(int id, int no, uint sn, string ip, int zona) =>
            Sql($"INSERT INTO t_b_Controller (f_ControllerID, f_ControllerNO, f_ControllerSN, f_IP, f_PORT, f_ZoneID) VALUES ({id}, {no}, {sn}, '{ip}', 60000, {zona})");
        Controladora(1, 1, 223181684, "192.0.2.20", 1);
        Controladora(4, 2, 423132691, "192.0.2.21", 1);
        Controladora(5, 5, 223181853, "192.0.2.212", 2);
        Controladora(6, 4, 223181630, "192.0.2.211", 2);
        Controladora(9, 7, 223303476, "192.0.2.214", 5);
        Controladora(10, 8, 225011114, "192.0.2.215", 2);
        Controladora(17, 13, 223206462, "192.0.2.220", 10);

        void Puerta(int id, int controladora, int no, string nombre, int habilitada = 1) =>
            Sql($"INSERT INTO t_b_Door (f_DoorID, f_ControllerID, f_DoorNO, f_DoorName, f_DoorEnabled) VALUES ({id}, {controladora}, {no}, '{nombre}', {habilitada})");
        Puerta(1, 1, 1, "Garita 2 - Entrada");
        Puerta(2, 1, 2, "Garita 2 - Salida");
        Puerta(7, 4, 1, "Garita 1 - Entrada 1");
        Puerta(11, 5, 1, "Presidencia - Parqueo");
        Puerta(12, 5, 2, "Contabilidad");
        Puerta(13, 6, 1, "AdmPrincipal");
        Puerta(14, 6, 2, "AdmPasillo");
        Puerta(21, 9, 1, "COMEDOR-Contenedor");
        Puerta(22, 9, 2, "ASI");
        Puerta(23, 10, 1, "Tecnologia");
        Puerta(24, 10, 2, "RRHH");
        Puerta(47, 17, 1, "PMO-Contenedor");
        Puerta(48, 17, 2, "m013-2", habilitada: 0);

        Sql("INSERT INTO t_b_ControlSeg (f_ControlSegID, f_ControlSegName) VALUES (2, NULL)");

        Sql("INSERT INTO t_b_Group (f_GroupID, f_GroupName, f_GroupNO) VALUES (3, 'CDS - GENERAL', 1)");
        Sql("INSERT INTO t_b_Group (f_GroupID, f_GroupName, f_GroupNO) VALUES (21, 'COLABORADORES - TECNOLOGIA', 2)");
        Sql("INSERT INTO t_b_Group (f_GroupID, f_GroupName, f_GroupNO) VALUES (22, 'COLABORADORES - ASI', 3)");

        void Persona(int id, string no, string nombre, long tarjeta, int grupo) =>
            Sql("INSERT INTO t_b_Consumer (f_ConsumerID, f_ConsumerNO, f_ConsumerName, f_CardNO, f_GroupID, f_BeginYMD, f_EndYMD) " +
                $"VALUES ({id}, '{no}', '{nombre}', {tarjeta}, {grupo}, #2024-01-15#, #2099-12-31 23:59:00#)");
        Persona(100, "5000500050011150", "ANA COLAB", 7700001, 21);
        Persona(101, "5000500050011151", "BETO COLAB SIN PUERTAS", 7700002, 21);
        Persona(102, "5000500050011140", "CARLA RESIDENTE", 7700003, 3);
        Persona(103, "123", "DARIO CDS CON OFICINA", 7700004, 3);
        Persona(104, "5000500050011149", "G PRUEBA", 7700005, 22);
        Persona(105, "50005000500119999", "EVA DIECISIETE DIGITOS", 7700006, 3);

        void Privilegio(int consumidor, int controladora, int puerta, int no, int franja = 1) =>
            Sql($"INSERT INTO t_d_Privilege (f_ControllerID, f_DoorID, f_ControlSegID, f_ConsumerID, f_DoorNO) VALUES ({controladora}, {puerta}, {franja}, {consumidor}, {no})");
        Privilegio(100, 10, 23, 1);
        Privilegio(100, 1, 1, 1);
        Privilegio(100, 4, 7, 1);
        Privilegio(102, 1, 1, 1);
        Privilegio(102, 1, 2, 2);
        Privilegio(103, 6, 13, 1);
        Privilegio(103, 6, 14, 2, franja: 2);
        Privilegio(104, 10, 23, 1);
        Privilegio(104, 10, 24, 2);
        Privilegio(104, 5, 11, 1);
        Privilegio(104, 1, 2, 2);

        cn.Close();
        return ruta;
    }
}

/// <summary>In-memory controllers: records every call, never touches the network.</summary>
public sealed class ControladorasFalsas : IControladoras
{
    public Dictionary<uint, PermisoTarjeta?> Actual { get; } = [];
    public HashSet<uint> SinRespuesta { get; } = [];
    public HashSet<uint> FallaAlEscribir { get; } = [];
    public List<string> Llamadas { get; } = [];
    public List<(uint Sn, PermisoTarjeta Permiso)> Agregados { get; } = [];
    public List<(uint Sn, uint Tarjeta)> Borrados { get; } = [];

    public Task<PermisoTarjeta?> ConsultarPermisoAsync(Destino destino, uint tarjeta, CancellationToken ct = default)
    {
        Llamadas.Add($"5A {destino.Sn}");
        if (SinRespuesta.Contains(destino.Sn)) throw new ControladoraSinRespuestaException(destino, "prueba");
        return Task.FromResult(Actual.TryGetValue(destino.Sn, out var p) && p?.Tarjeta == tarjeta ? p : null);
    }

    public Task<bool> AgregarPermisoAsync(Destino destino, PermisoTarjeta permiso, CancellationToken ct = default)
    {
        Llamadas.Add($"50 {destino.Sn}");
        if (SinRespuesta.Contains(destino.Sn) || FallaAlEscribir.Contains(destino.Sn)) throw new ControladoraSinRespuestaException(destino, "prueba");
        Agregados.Add((destino.Sn, permiso));
        return Task.FromResult(true);
    }

    public Task<bool> BorrarPermisoAsync(Destino destino, uint tarjeta, CancellationToken ct = default)
    {
        Llamadas.Add($"52 {destino.Sn}");
        if (SinRespuesta.Contains(destino.Sn) || FallaAlEscribir.Contains(destino.Sn)) throw new ControladoraSinRespuestaException(destino, "prueba");
        Borrados.Add((destino.Sn, tarjeta));
        return Task.FromResult(true);
    }

    public Task<bool> RespondeAsync(Destino destino, CancellationToken ct = default)
    {
        Llamadas.Add($"20 {destino.Sn}");
        return Task.FromResult(!SinRespuesta.Contains(destino.Sn));
    }
}
