using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;

namespace AccessAgent.Tests;

public class WgProtocolTests
{
    private const uint Sn = 225011114; // 0x0D6C_4A2A

    [Fact]
    public void Estado_es_un_paquete_de_64_bytes_con_tipo_funcion_sn_y_secuencia()
    {
        var p = WgProtocol.ConsultaEstado(Sn, 0x01020304);
        Assert.Equal(64, p.Length);
        Assert.Equal(0x17, p[0]);
        Assert.Equal(0x20, p[1]);
        Assert.Equal(0, p[2]);
        Assert.Equal(0, p[3]);
        Assert.Equal(BitConverter.GetBytes(Sn), p[4..8]); // little-endian
        Assert.Equal(new byte[] { 0x04, 0x03, 0x02, 0x01 }, p[40..44]);
        Assert.All(p[8..40], b => Assert.Equal(0, b));
        Assert.All(p[44..], b => Assert.Equal(0, b));
    }

    [Fact]
    public void Consulta_de_tarjeta_pone_la_tarjeta_en_little_endian_en_el_byte_8()
    {
        var p = WgProtocol.ConsultaPermiso(Sn, 7, 7711598); // 0x0075_AB6E
        Assert.Equal(0x5A, p[1]);
        Assert.Equal(new byte[] { 0x6E, 0xAB, 0x75, 0x00 }, p[8..12]);
        Assert.All(p[12..40], b => Assert.Equal(0, b));
    }

    [Fact]
    public void Agregar_permiso_arma_tarjeta_fechas_bcd_puertas_y_clave()
    {
        var permiso = new PermisoTarjeta(7711598, new DateOnly(2026, 12, 2), new DateOnly(2099, 12, 31), [1, 0, 2, 0], 345678);
        var p = WgProtocol.AgregarPermiso(Sn, 99, permiso);
        Assert.Equal(0x50, p[1]);
        Assert.Equal(new byte[] { 0x6E, 0xAB, 0x75, 0x00 }, p[8..12]);
        Assert.Equal(new byte[] { 0x20, 0x26, 0x12, 0x02 }, p[12..16]);
        Assert.Equal(new byte[] { 0x20, 0x99, 0x12, 0x31 }, p[16..20]);
        Assert.Equal(new byte[] { 1, 0, 2, 0 }, p[20..24]);
        Assert.Equal(new byte[] { 0x4E, 0x46, 0x05 }, p[24..27]); // 345678 = 0x05464E
        Assert.All(p[27..40], b => Assert.Equal(0, b));
        Assert.Equal(99u, BitConverter.ToUInt32(p, 40));
    }

    [Fact]
    public void Borrar_permiso_lleva_solo_la_tarjeta()
    {
        var p = WgProtocol.BorrarPermiso(Sn, 5, 7711598);
        Assert.Equal(0x52, p[1]);
        Assert.Equal(new byte[] { 0x6E, 0xAB, 0x75, 0x00 }, p[8..12]);
        Assert.All(p[12..40], b => Assert.Equal(0, b));
    }

    [Theory]
    [InlineData(2026, 12, 2, new byte[] { 0x20, 0x26, 0x12, 0x02 })]
    [InlineData(2099, 12, 31, new byte[] { 0x20, 0x99, 0x12, 0x31 })]
    [InlineData(2000, 1, 1, new byte[] { 0x20, 0x00, 0x01, 0x01 })]
    public void Fechas_bcd_ida_y_vuelta(int y, int m, int d, byte[] bcd)
    {
        var fecha = new DateOnly(y, m, d);
        Assert.Equal(bcd, WgProtocol.FechaBcd(fecha));
        Assert.Equal(fecha, WgProtocol.LeerFechaBcd(bcd));
    }

    [Theory]
    [InlineData(new byte[] { 0x00, 0x00, 0x00, 0x00 })]
    [InlineData(new byte[] { 0x20, 0x26, 0x13, 0x01 })] // month 13
    [InlineData(new byte[] { 0x20, 0x26, 0x02, 0x30 })] // Feb 30
    [InlineData(new byte[] { 0x20, 0x2A, 0x01, 0x01 })] // not BCD
    public void Fechas_bcd_invalidas_devuelven_null(byte[] bcd) => Assert.Null(WgProtocol.LeerFechaBcd(bcd));

    [Fact]
    public void Lee_la_respuesta_de_consulta_de_tarjeta()
    {
        var permiso = new PermisoTarjeta(7711598, new DateOnly(2025, 3, 4), new DateOnly(2099, 12, 31), [1, 1, 0, 0], 345678);
        var paquete = WgProtocol.AgregarPermiso(Sn, 42, permiso); // the 0x5A reply has the same layout
        paquete[1] = 0x5A;
        var r = WgProtocol.Parsear(paquete, 0x5A, Sn, 42);
        Assert.NotNull(r);
        var leido = WgProtocol.LeerPermiso(r!);
        Assert.NotNull(leido);
        Assert.Equal(7711598u, leido!.Tarjeta);
        Assert.Equal(new DateOnly(2025, 3, 4), leido.Desde);
        Assert.Equal(new DateOnly(2099, 12, 31), leido.Hasta);
        Assert.Equal(new byte[] { 1, 1, 0, 0 }, leido.Puertas);
        Assert.Equal(345678u, leido.Pin);
    }

    [Fact]
    public void Tarjeta_cero_en_la_respuesta_significa_que_no_esta()
    {
        var paquete = WgProtocol.ConsultaPermiso(Sn, 3, 0);
        var r = WgProtocol.Parsear(paquete, 0x5A, Sn, 3)!;
        Assert.Null(WgProtocol.LeerPermiso(r));
    }

    [Fact]
    public void Parsear_rechaza_largo_tipo_funcion_sn_o_secuencia_distintos()
    {
        var bueno = WgProtocol.ConsultaEstado(Sn, 10);
        Assert.NotNull(WgProtocol.Parsear(bueno, 0x20, Sn, 10));
        Assert.Null(WgProtocol.Parsear(bueno[..63], 0x20, Sn, 10));
        Assert.Null(WgProtocol.Parsear(bueno, 0x5A, Sn, 10));
        Assert.Null(WgProtocol.Parsear(bueno, 0x20, Sn + 1, 10));
        Assert.Null(WgProtocol.Parsear(bueno, 0x20, Sn, 11));
        var otroTipo = (byte[])bueno.Clone();
        otroTipo[0] = 0x18;
        Assert.Null(WgProtocol.Parsear(otroTipo, 0x20, Sn, 10));
    }

    [Fact]
    public void Exito_es_byte_8_igual_a_1()
    {
        var p = WgProtocol.BorrarPermiso(Sn, 1, 5);
        p[8] = 1;
        Assert.True(WgProtocol.LeerExito(WgProtocol.Parsear(p, 0x52, Sn, 1)!));
        p[8] = 0;
        Assert.False(WgProtocol.LeerExito(WgProtocol.Parsear(p, 0x52, Sn, 1)!));
    }

    [Fact]
    public void Solo_existen_cuatro_funciones_y_ninguna_otra_se_puede_construir()
    {
        Assert.Equal(new byte[] { 0x20, 0x5A, 0x50, 0x52 }, WgProtocol.FuncionesPermitidas.ToArray());
        for (var f = 0; f <= 255; f++)
        {
            var funcion = (byte)f;
            if (WgProtocol.FuncionesPermitidas.Contains(funcion))
                Assert.Equal(64, WgProtocol.Construir(funcion, Sn, 1).Length);
            else
                Assert.Throws<InvalidOperationException>(() => WgProtocol.Construir(funcion, Sn, 1));
        }
    }

    [Fact]
    public void El_codigo_no_contiene_borrar_todo_ni_carga_masiva()
    {
        // Hard rule: no code path for the clear-all (0x54) or bulk-upload (0x56) functions.
        var src = Path.Combine(Rutas.CarpetaAgente(), "src");
        var archivos = Directory.GetFiles(src, "*.cs", SearchOption.AllDirectories);
        Assert.NotEmpty(archivos);
        var prohibido = new Regex(@"0x0*5[46]\b|\b(84|86)\b\s*\)|\(byte\)\s*(84|86)\b", RegexOptions.IgnoreCase);
        foreach (var archivo in archivos)
        {
            var texto = File.ReadAllText(archivo);
            Assert.False(prohibido.IsMatch(texto), $"{Path.GetFileName(archivo)} menciona una función WG prohibida.");
        }
    }

    [Fact]
    public void Agregar_rechaza_perfiles_mal_formados()
    {
        Assert.Throws<ArgumentException>(() => WgProtocol.AgregarPermiso(Sn, 1, new PermisoTarjeta(1, DateOnly.MinValue, DateOnly.MaxValue, [1, 1, 1], 1)));
        Assert.Throws<ArgumentException>(() => WgProtocol.AgregarPermiso(Sn, 1, new PermisoTarjeta(0, new DateOnly(2026, 1, 1), new DateOnly(2099, 1, 1), [1, 0, 0, 0], 1)));
    }
}

public class WgClientTests
{
    private const uint Sn = 225011114;

    /// <summary>A fake controller on 127.0.0.1 only.</summary>
    private sealed class ControladoraLocal : IDisposable
    {
        private readonly UdpClient _udp = new(new IPEndPoint(IPAddress.Loopback, 0));
        private readonly CancellationTokenSource _fin = new();
        public int Puerto => ((IPEndPoint)_udp.Client.LocalEndPoint!).Port;
        public List<byte[]> Recibidos { get; } = [];
        public int IgnorarPrimeros { get; set; }
        public bool EnviarBasuraAntes { get; set; }

        public ControladoraLocal()
        {
            _ = Task.Run(async () =>
            {
                while (!_fin.IsCancellationRequested)
                {
                    UdpReceiveResult r;
                    try { r = await _udp.ReceiveAsync(_fin.Token); } catch { return; }
                    lock (Recibidos) Recibidos.Add(r.Buffer);
                    if (Recibidos.Count <= IgnorarPrimeros) continue;
                    var respuesta = (byte[])r.Buffer.Clone();
                    if (EnviarBasuraAntes)
                    {
                        var vieja = (byte[])respuesta.Clone();
                        vieja[40] ^= 0xFF; // another sequence id
                        await _udp.SendAsync(vieja, r.RemoteEndPoint);
                    }
                    respuesta[8] = 1;
                    await _udp.SendAsync(respuesta, r.RemoteEndPoint);
                }
            });
        }

        public Destino Destino(uint sn = Sn) => new(sn, "127.0.0.1", Puerto);

        public void Dispose()
        {
            _fin.Cancel();
            _udp.Dispose();
        }
    }

    [Fact]
    public async Task Rechaza_una_controladora_fuera_de_la_lista_sin_enviar_nada()
    {
        using var falsa = new ControladoraLocal();
        var cliente = new WgClient([Sn], TimeSpan.FromMilliseconds(300));
        await Assert.ThrowsAsync<ControladoraNoPermitidaException>(() => cliente.EstadoAsync(falsa.Destino(223181684)));
        await Assert.ThrowsAsync<ControladoraNoPermitidaException>(() => cliente.ConsultarPermisoAsync(falsa.Destino(223181684), 1));
        await Assert.ThrowsAsync<ControladoraNoPermitidaException>(() =>
            cliente.AgregarPermisoAsync(falsa.Destino(223181684), new PermisoTarjeta(1, new DateOnly(2026, 1, 1), new DateOnly(2099, 1, 1), [1, 0, 0, 0], 345678)));
        await Assert.ThrowsAsync<ControladoraNoPermitidaException>(() => cliente.BorrarPermisoAsync(falsa.Destino(223181684), 1));
        Assert.False(await Task.Run(async () => { await Task.Delay(200); return falsa.Recibidos.Count > 0; }));
    }

    [Fact]
    public async Task Envia_y_recibe_la_respuesta_con_la_misma_secuencia()
    {
        using var falsa = new ControladoraLocal { EnviarBasuraAntes = true };
        var cliente = new WgClient([Sn], TimeSpan.FromSeconds(2));
        var ok = await cliente.AgregarPermisoAsync(falsa.Destino(),
            new PermisoTarjeta(7711598, new DateOnly(2026, 12, 2), new DateOnly(2099, 12, 31), [1, 1, 0, 0], 345678));
        Assert.True(ok);
        Assert.Single(falsa.Recibidos);
        Assert.Equal(0x50, falsa.Recibidos[0][1]);
    }

    [Fact]
    public async Task Reintenta_hasta_tres_veces()
    {
        using var falsa = new ControladoraLocal { IgnorarPrimeros = 2 };
        var cliente = new WgClient([Sn], TimeSpan.FromMilliseconds(300));
        var r = await cliente.EstadoAsync(falsa.Destino());
        Assert.Equal(0x20, r.Respuesta.Funcion);
        Assert.Equal(3, falsa.Recibidos.Count);
    }

    [Fact]
    public async Task Sin_respuesta_tras_tres_intentos_lanza_excepcion()
    {
        using var falsa = new ControladoraLocal { IgnorarPrimeros = 100 };
        var cliente = new WgClient([Sn], TimeSpan.FromMilliseconds(200));
        await Assert.ThrowsAsync<ControladoraSinRespuestaException>(() => cliente.ConsultarPermisoAsync(falsa.Destino(), 5));
        Assert.Equal(3, falsa.Recibidos.Count);
        Assert.False(await cliente.RespondeAsync(falsa.Destino()));
    }
}
