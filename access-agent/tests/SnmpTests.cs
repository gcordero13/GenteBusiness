using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;

namespace AccessAgent.Tests;

/// <summary>In-memory SNMP agent with real GET/GETNEXT semantics over a canned dump.</summary>
public sealed class SnmpEnMemoria(SortedDictionary<Oid, SnmpValor> datos) : IConsultaSnmp
{
    public int Consultas { get; private set; }

    public static SnmpEnMemoria Desde(string volcado) => new(VolcadoSnmp.Parsear(volcado));

    public Task<IReadOnlyList<VarBind>> GetAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default)
    {
        Consultas++;
        return Task.FromResult<IReadOnlyList<VarBind>>([.. oids.Select(o =>
            new VarBind(o, datos.TryGetValue(o, out var v) ? v : SnmpValor.Especial(TipoSnmp.NoSuchObject)))]);
    }

    public Task<IReadOnlyList<VarBind>> GetNextAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default)
    {
        Consultas++;
        return Task.FromResult<IReadOnlyList<VarBind>>([.. oids.Select(o =>
        {
            var siguiente = datos.Keys.FirstOrDefault(k => k.CompareTo(o) > 0);
            return siguiente is null
                ? new VarBind(o, SnmpValor.Especial(TipoSnmp.EndOfMibView))
                : new VarBind(siguiente, datos[siguiente]);
        })]);
    }
}

/// <summary>Builds SNMP responses for the fake printers (the agent itself can only build GET/GETNEXT).</summary>
public static class RespuestaSnmpPrueba
{
    public static byte[] Construir(int requestId, string comunidad, IEnumerable<VarBind> varbinds, int errorStatus = 0, int version = 1)
    {
        byte[] lista = [.. varbinds.SelectMany(vb => Ber.Tlv(0x30, [.. Ber.Tlv(0x06, Ber.CodificarOid(vb.Oid)), .. Ber.CodificarValor(vb.Valor)]))];
        byte[] cuerpo =
        [
            .. Ber.Tlv(0x02, Ber.CodificarEntero(requestId)),
            .. Ber.Tlv(0x02, Ber.CodificarEntero(errorStatus)),
            .. Ber.Tlv(0x02, Ber.CodificarEntero(0)),
            .. Ber.Tlv(0x30, lista),
        ];
        return Ber.Tlv(0x30, [.. Ber.Tlv(0x02, Ber.CodificarEntero(version)), .. Ber.Tlv(0x04, Encoding.ASCII.GetBytes(comunidad)), .. Ber.Tlv(Ber.PduRespuesta, cuerpo)]);
    }
}

public class BerTests
{
    [Fact]
    public void Get_de_sysDescr_es_identico_al_de_net_snmp()
    {
        // snmpget -v2c -c public <ip> 1.3.6.1.2.1.1.1.0 with request-id 1.
        var esperado = Convert.FromHexString("302602010104067075626C6963A019020101020100020100300E300C06082B060102010101000500");
        Assert.Equal(esperado, Ber.Solicitud(Ber.PduGet, "public", 1, [Oid.Parse("1.3.6.1.2.1.1.1.0")]));
    }

    [Fact]
    public void GetNext_usa_la_pdu_A1()
    {
        var p = Ber.Solicitud(Ber.PduGetNext, "public", 7, [Oid.Parse("1.3.6.1.2.1.43.11.1.1.9")]);
        var m = Ber.Parsear(p);
        Assert.Equal(0xA1, m.Pdu);
        Assert.Equal(7, m.RequestId);
        Assert.Equal("public", m.Comunidad);
        Assert.Equal(1, m.Version);
        Assert.Equal("1.3.6.1.2.1.43.11.1.1.9", m.VarBinds.Single().Oid.ToString());
        Assert.Equal(TipoSnmp.Null, m.VarBinds.Single().Valor.Tipo);
    }

    [Theory]
    [InlineData(0L, "00")]
    [InlineData(127L, "7F")]
    [InlineData(128L, "0080")]
    [InlineData(256L, "0100")]
    [InlineData(-1L, "FF")]
    [InlineData(-3L, "FD")]
    [InlineData(-128L, "80")]
    [InlineData(-129L, "FF7F")]
    [InlineData(2147483647L, "7FFFFFFF")]
    public void Enteros_en_complemento_a_dos_minimo(long valor, string hex)
    {
        Assert.Equal(hex, Convert.ToHexString(Ber.CodificarEntero(valor)));
        Assert.Equal(valor, Ber.DecodificarEntero(Convert.FromHexString(hex)));
    }

    [Theory]
    [InlineData(0L, "00")]
    [InlineData(200L, "00C8")]
    [InlineData(4294967295L, "00FFFFFFFF")]
    public void Sin_signo_lleva_cero_inicial_si_hace_falta(long valor, string hex)
    {
        Assert.Equal(hex, Convert.ToHexString(Ber.CodificarSinSigno((ulong)valor)));
        Assert.Equal(valor, Ber.DecodificarSinSigno(Convert.FromHexString(hex)));
    }

    [Theory]
    [InlineData("1.3.6.1.2.1.1.1.0", "2B06010201010100")]
    [InlineData("1.3.6.1.2.1.43.11.1.1.9.1.1", "2B060102012B0B0101090101")]
    [InlineData("1.3.6.1.4.1.367.3.2.1", "2B06010401826F030201")] // 367 = 0x82 0x6F
    [InlineData("2.999.3", "883703")]
    public void Oid_ida_y_vuelta(string oid, string hex)
    {
        Assert.Equal(hex, Convert.ToHexString(Ber.CodificarOid(Oid.Parse(oid))));
        Assert.Equal(oid, Ber.DecodificarOid(Convert.FromHexString(hex)).ToString());
    }

    [Fact]
    public void Largos_largos_en_forma_extendida()
    {
        Assert.Equal("7F", Convert.ToHexString(Ber.CodificarLargo(127)));
        Assert.Equal("8180", Convert.ToHexString(Ber.CodificarLargo(128)));
        Assert.Equal("820100", Convert.ToHexString(Ber.CodificarLargo(256)));
        var largo = new string('x', 300);
        var p = RespuestaSnmpPrueba.Construir(5, "public", [new VarBind(Oid.Parse("1.3.6.1.2.1.1.1.0"), SnmpValor.Texto(largo))]);
        Assert.Equal(largo, Ber.Parsear(p).VarBinds[0].Valor.ComoTexto());
    }

    [Fact]
    public void Respuesta_con_todos_los_tipos_ida_y_vuelta()
    {
        var oid = Oid.Parse("1.3.6.1.2.1.43.11.1.1.9.1.1");
        var valores = new[]
        {
            SnmpValor.Entero(-3), SnmpValor.Texto("Toner Negro ñ"), SnmpValor.Octetos([0x80, 0x00]),
            SnmpValor.Especial(TipoSnmp.Null), SnmpValor.DeOid(Oid.Parse("1.3.6.1.4.1.11")),
            SnmpValor.Octetos([192, 168, 30, 60], TipoSnmp.IpAddress), SnmpValor.SinSigno(TipoSnmp.Counter32, 4294967295),
            SnmpValor.SinSigno(TipoSnmp.Gauge32, 7), SnmpValor.SinSigno(TipoSnmp.TimeTicks, 123456),
            SnmpValor.SinSigno(TipoSnmp.Counter64, 1L << 40), SnmpValor.Especial(TipoSnmp.NoSuchObject),
            SnmpValor.Especial(TipoSnmp.NoSuchInstance), SnmpValor.Especial(TipoSnmp.EndOfMibView),
        };
        var m = Ber.Parsear(RespuestaSnmpPrueba.Construir(99, "public", valores.Select(v => new VarBind(oid, v))));
        Assert.Equal(Ber.PduRespuesta, m.Pdu);
        Assert.Equal(99, m.RequestId);
        Assert.Equal(valores.Length, m.VarBinds.Count);
        for (var i = 0; i < valores.Length; i++)
        {
            Assert.Equal(valores[i].Tipo, m.VarBinds[i].Valor.Tipo);
            Assert.Equal(VolcadoSnmp.Valor(valores[i]), VolcadoSnmp.Valor(m.VarBinds[i].Valor));
        }
        Assert.Equal("Toner Negro ñ", m.VarBinds[1].Valor.ComoTexto());
        Assert.Equal(-3, m.VarBinds[0].Valor.ComoEntero());
        Assert.True(m.VarBinds[12].Valor.EsExcepcion);
    }

    [Theory]
    [InlineData("")]
    [InlineData("30")]
    [InlineData("3005020101")]          // truncated
    [InlineData("0403616263")]          // not a SEQUENCE
    [InlineData("3084FFFFFFFF")]        // absurd length
    public void Mensajes_mal_formados_lanzan_FormatException(string hex)
    {
        Assert.Throws<FormatException>(() => Ber.Parsear(Convert.FromHexString(hex)));
    }

    [Fact]
    public void Texto_latin1_cuando_no_es_utf8_y_sin_nulos_finales()
    {
        Assert.Equal("Tóner", SnmpValor.Octetos([0x54, 0xF3, 0x6E, 0x65, 0x72, 0x00, 0x00]).ComoTexto());
    }

    [Fact]
    public void Volcado_ida_y_vuelta()
    {
        var datos = new SortedDictionary<Oid, SnmpValor>
        {
            [Oid.Parse("1.3.6.1.2.1.1.1.0")] = SnmpValor.Texto("Línea 1\r\nLínea \"2\" \\ fin"),
            [Oid.Parse("1.3.6.1.2.1.25.3.5.1.2.1")] = SnmpValor.Octetos([0x20]), // lowToner = a space: must stay exact
            [Oid.Parse("1.3.6.1.2.1.25.3.5.1.2.2")] = SnmpValor.Octetos([0x00, 0x80]),
            [Oid.Parse("1.3.6.1.2.1.43.10.2.1.4.1.1")] = SnmpValor.SinSigno(TipoSnmp.Counter32, 45210),
            [Oid.Parse("1.3.6.1.2.1.43.11.1.1.9.1.5")] = SnmpValor.Entero(-3),
        };
        var texto = VolcadoSnmp.Formatear(datos);
        Assert.Contains("1.3.6.1.2.1.25.3.5.1.2.2 = HEX: 0080", texto);
        var vuelta = VolcadoSnmp.Parsear(texto);
        Assert.Equal(texto, VolcadoSnmp.Formatear(vuelta));
        Assert.Equal([0x20], vuelta[Oid.Parse("1.3.6.1.2.1.25.3.5.1.2.1")].Bytes);
        Assert.Equal("Línea 1\r\nLínea \"2\" \\ fin", vuelta[Oid.Parse("1.3.6.1.2.1.1.1.0")].ComoTexto());
    }

    [Fact]
    public void Oid_orden_de_recorrido()
    {
        Assert.True(Oid.Parse("1.3.6.1.2.1.43.11.1.1.6.1.2").CompareTo(Oid.Parse("1.3.6.1.2.1.43.11.1.1.6.1.10")) < 0);
        Assert.True(Oid.Parse("1.3.6.1.2.1.43.11.1.1.6").CompareTo(Oid.Parse("1.3.6.1.2.1.43.11.1.1.6.1")) < 0);
        Assert.True(Oid.Parse("1.3.6.1.2.1.43.11.1.1.6.1.1").EmpiezaCon(Oid.Parse("1.3.6.1.2.1.43.11.1.1.6")));
        Assert.False(Oid.Parse("1.3.6.1.2.1.43.11.1.1.60").EmpiezaCon(Oid.Parse("1.3.6.1.2.1.43.11.1.1.6")));
        Assert.Throws<FormatException>(() => Oid.Parse("1.3.x"));
    }
}

public class SoloLecturaSnmpTests
{
    [Fact]
    public void Solo_se_pueden_construir_GET_y_GETNEXT()
    {
        for (var pdu = 0; pdu <= 0xFF; pdu++)
        {
            if (pdu is 0xA0 or 0xA1)
            {
                Assert.NotEmpty(Ber.Solicitud((byte)pdu, "public", 1, [Oid.Parse("1.3.6.1.2.1.1.1.0")]));
                continue;
            }
            Assert.Throws<InvalidOperationException>(() => Ber.Solicitud((byte)pdu, "public", 1, [Oid.Parse("1.3.6.1.2.1.1.1.0")]));
        }
    }

    [Fact]
    public void El_cliente_solo_expone_Get_y_GetNext()
    {
        Assert.Equal(["GetAsync", "GetNextAsync"], typeof(IConsultaSnmp).GetMethods().Select(m => m.Name).Order().ToArray());
        var publicos = typeof(SnmpCliente).GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly)
            .Where(m => !m.IsSpecialName).Select(m => m.Name).Distinct().Order().ToArray();
        Assert.Equal(["Dispose", "GetAsync", "GetNextAsync"], publicos);
        var pdus = typeof(Ber).GetFields(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static)
            .Where(f => f.IsLiteral && f.FieldType == typeof(byte)).Select(f => (byte)f.GetRawConstantValue()!)
            .Where(b => b >= 0xA0 && b <= 0xBF).Order().ToArray();
        Assert.Equal(new byte[] { 0xA0, 0xA1, 0xA2 }, pdus);
    }

    [Fact]
    public void El_codigo_no_contiene_SNMP_SET()
    {
        // Hard rule: nothing is ever written to a printer. SetRequest is PDU 0xA3 (163).
        var src = Path.Combine(Rutas.CarpetaAgente(), "src");
        var archivos = Directory.GetFiles(src, "*.cs", SearchOption.AllDirectories);
        Assert.Contains(archivos, a => a.EndsWith("Snmp.cs", StringComparison.Ordinal));
        var prohibido = new Regex(@"0x0*A3\b|\(byte\)\s*163\b|SetRequest|PduSet|\bSetAsync\b|snmpset", RegexOptions.IgnoreCase);
        foreach (var archivo in archivos)
            Assert.False(prohibido.IsMatch(File.ReadAllText(archivo)), $"{Path.GetFileName(archivo)} menciona un SNMP SET.");
    }
}

public class SnmpClienteTests
{
    /// <summary>A fake printer on 127.0.0.1 answering from a canned dump.</summary>
    private sealed class ImpresoraLocal : IDisposable
    {
        private readonly UdpClient _udp = new(new IPEndPoint(IPAddress.Loopback, 0));
        private readonly CancellationTokenSource _fin = new();
        private readonly SnmpEnMemoria _datos;
        public int Puerto => ((IPEndPoint)_udp.Client.LocalEndPoint!).Port;
        public List<MensajeSnmp> Recibidos { get; } = [];
        public int IgnorarPrimeros { get; set; }
        public bool EnviarAjenoAntes { get; set; }
        public int ErrorStatus { get; set; }

        public ImpresoraLocal(string volcado)
        {
            _datos = SnmpEnMemoria.Desde(volcado);
            _ = Task.Run(async () =>
            {
                while (!_fin.IsCancellationRequested)
                {
                    UdpReceiveResult r;
                    try { r = await _udp.ReceiveAsync(_fin.Token); } catch { return; }
                    var m = Ber.Parsear(r.Buffer);
                    int n;
                    lock (Recibidos) { Recibidos.Add(m); n = Recibidos.Count; }
                    if (n <= IgnorarPrimeros) continue;
                    var oids = m.VarBinds.Select(v => v.Oid).ToList();
                    var vbs = m.Pdu == Ber.PduGet ? await _datos.GetAsync(oids) : await _datos.GetNextAsync(oids);
                    if (EnviarAjenoAntes)
                    {
                        await _udp.SendAsync(new byte[] { 1, 2, 3 }, r.RemoteEndPoint);
                        await _udp.SendAsync(RespuestaSnmpPrueba.Construir(m.RequestId + 1, "public", [new VarBind(oids[0], SnmpValor.Texto("ajeno"))]), r.RemoteEndPoint);
                    }
                    await _udp.SendAsync(RespuestaSnmpPrueba.Construir(m.RequestId, m.Comunidad, ErrorStatus == 0 ? vbs : m.VarBinds, ErrorStatus), r.RemoteEndPoint);
                }
            });
        }

        public SnmpCliente Cliente(TimeSpan? espera = null) => new("127.0.0.1", "public", espera ?? TimeSpan.FromSeconds(2), 2, Puerto);

        public void Dispose()
        {
            _fin.Cancel();
            _udp.Dispose();
        }
    }

    private const string Pequena = """
        1.3.6.1.2.1.1.1.0 = STRING: "Impresora de prueba"
        1.3.6.1.2.1.43.11.1.1.9.1.1 = INTEGER: 50
        1.3.6.1.2.1.43.11.1.1.9.1.2 = INTEGER: -3
        1.3.6.1.2.1.43.12.1.1.4.1.1 = STRING: "black"
        """;

    [Fact]
    public async Task Get_y_walk_por_udp_ignorando_paquetes_ajenos()
    {
        using var falsa = new ImpresoraLocal(Pequena) { EnviarAjenoAntes = true };
        using var cliente = falsa.Cliente();
        var r = await cliente.GetAsync([OidsImpresora.SysDescr]);
        Assert.Equal("Impresora de prueba", r[0].Valor.ComoTexto());
        var niveles = await cliente.WalkAsync(OidsImpresora.PrtMarkerSuppliesLevel);
        Assert.Equal([50L, -3L], niveles.Select(v => v.Valor.ComoEntero()!.Value));
        // 1 GET + 3 GETNEXT (the third leaves the column)
        Assert.Equal(4, falsa.Recibidos.Count);
        Assert.All(falsa.Recibidos, m => Assert.True(m.Pdu is 0xA0 or 0xA1));
        Assert.All(falsa.Recibidos, m => Assert.Equal("public", m.Comunidad));
    }

    [Fact]
    public async Task Reintenta_dos_veces_con_la_misma_solicitud()
    {
        using var falsa = new ImpresoraLocal(Pequena) { IgnorarPrimeros = 2 };
        using var cliente = falsa.Cliente(TimeSpan.FromMilliseconds(300));
        var r = await cliente.GetAsync([OidsImpresora.SysDescr]);
        Assert.Equal("Impresora de prueba", r[0].Valor.ComoTexto());
        Assert.Equal(3, falsa.Recibidos.Count);
        Assert.Single(falsa.Recibidos.Select(m => m.RequestId).Distinct());
    }

    [Fact]
    public async Task Sin_respuesta_tras_tres_intentos_da_lectura_fallida()
    {
        using var falsa = new ImpresoraLocal(Pequena) { IgnorarPrimeros = 100 };
        using var cliente = falsa.Cliente(TimeSpan.FromMilliseconds(200));
        var ex = await Assert.ThrowsAsync<ImpresoraSinRespuestaException>(() => cliente.GetAsync([OidsImpresora.SysDescr]));
        Assert.Equal("La impresora no respondió (127.0.0.1)", ex.Message);
        Assert.Equal(3, falsa.Recibidos.Count);

        var lectura = await LectorImpresora.LeerAsync(cliente, "id-1", "192.168.30.99", new DateTime(2026, 12, 3, 14, 0, 0, DateTimeKind.Utc));
        Assert.False(lectura.Ok);
        Assert.Equal("La impresora no respondió (192.168.30.99)", lectura.Error);
        Assert.Equal("2026-12-03T14:00:00Z", lectura.LeidaAt);
        Assert.Empty(lectura.Suministros);
    }

    [Fact]
    public async Task Agente_v1_con_noSuchName_termina_el_recorrido()
    {
        using var falsa = new ImpresoraLocal(Pequena) { ErrorStatus = 2 };
        using var cliente = falsa.Cliente();
        Assert.Empty(await cliente.WalkAsync(OidsImpresora.PrtMarkerSuppliesLevel));
        Assert.Null(await cliente.GetUnoAsync(OidsImpresora.SysDescr));
    }

    [Fact]
    public async Task Lectura_completa_por_udp()
    {
        using var falsa = new ImpresoraLocal(ImpresorasTests.Hp);
        using var cliente = falsa.Cliente();
        var lectura = await LectorImpresora.LeerAsync(cliente, "id-hp", "127.0.0.1");
        Assert.True(lectura.Ok, lectura.Error);
        Assert.Equal("HP LaserJet Pro M402dn", lectura.Modelo);
        Assert.Equal(20, lectura.Suministros.Single().Porcentaje);
    }

    [Fact]
    public async Task Ip_invalida_no_envia_nada()
    {
        using var cliente = new SnmpCliente("no-es-ip");
        await Assert.ThrowsAsync<SnmpException>(() => cliente.GetAsync([OidsImpresora.SysDescr]));
        var lectura = await LectorImpresora.LeerAsync(cliente, "x", "no-es-ip");
        Assert.False(lectura.Ok);
        Assert.Contains("no-es-ip", lectura.Error);
    }
}
