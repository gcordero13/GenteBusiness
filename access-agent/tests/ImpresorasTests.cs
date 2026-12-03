using System.Net;
using System.Text;
using System.Text.Json;

namespace AccessAgent.Tests;

public class ImpresorasTests
{
    private const string Ahora = "2026-12-03T14:00:00Z";

    // Canned answers in the --probar-impresora format (serial numbers replaced by placeholders).

    /// <summary>HP LaserJet: one toner, raw units (max 9000), idle.</summary>
    public const string Hp = """
        1.3.6.1.2.1.1.1.0 = STRING: "HP ETHERNET MULTI-ENVIRONMENT,ROM none,JETDIRECT,JD153,EEPROM JSI00000000,CIDATE 06/19/2023"
        1.3.6.1.2.1.25.3.2.1.3.1 = STRING: "HP LaserJet Pro M402dn"
        1.3.6.1.2.1.25.3.2.1.5.1 = INTEGER: 2
        1.3.6.1.2.1.25.3.5.1.1.1 = INTEGER: 3
        1.3.6.1.2.1.25.3.5.1.2.1 = HEX: 00
        1.3.6.1.2.1.43.5.1.1.17.1 = STRING: "PHBSERIE01"
        1.3.6.1.2.1.43.10.2.1.4.1.1 = COUNTER32: 123456
        1.3.6.1.2.1.43.11.1.1.3.1.1 = INTEGER: 1
        1.3.6.1.2.1.43.11.1.1.5.1.1 = INTEGER: 3
        1.3.6.1.2.1.43.11.1.1.6.1.1 = STRING: "Black Cartridge HP CF226A"
        1.3.6.1.2.1.43.11.1.1.7.1.1 = INTEGER: 7
        1.3.6.1.2.1.43.11.1.1.8.1.1 = INTEGER: 9000
        1.3.6.1.2.1.43.11.1.1.9.1.1 = INTEGER: 1800
        1.3.6.1.2.1.43.12.1.1.4.1.1 = STRING: "black"
        """;

    /// <summary>Ricoh color MFP: K/C/M/Y toners in % (max 100), "some remaining" (-3), an empty one and a waste toner box.</summary>
    public const string Ricoh = """
        1.3.6.1.2.1.1.1.0 = STRING: "RICOH IM C300 1.04 / RICOH Network Printer C model / RICOH Network Scanner C model / RICOH Network Facsimile C model"
        1.3.6.1.2.1.25.3.2.1.3.1 = STRING: "RICOH IM C300 1.04"
        1.3.6.1.2.1.25.3.2.1.5.1 = INTEGER: 3
        1.3.6.1.2.1.25.3.5.1.1.1 = INTEGER: 4
        1.3.6.1.2.1.25.3.5.1.2.1 = HEX: 8000
        1.3.6.1.2.1.43.5.1.1.17.1 = STRING: "SERIE-RICOH"
        1.3.6.1.2.1.43.10.2.1.4.1.1 = COUNTER32: 45210
        1.3.6.1.2.1.43.11.1.1.3.1.1 = INTEGER: 1
        1.3.6.1.2.1.43.11.1.1.3.1.2 = INTEGER: 2
        1.3.6.1.2.1.43.11.1.1.3.1.3 = INTEGER: 3
        1.3.6.1.2.1.43.11.1.1.3.1.4 = INTEGER: 4
        1.3.6.1.2.1.43.11.1.1.3.1.5 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.5.1.1 = INTEGER: 3
        1.3.6.1.2.1.43.11.1.1.5.1.2 = INTEGER: 3
        1.3.6.1.2.1.43.11.1.1.5.1.3 = INTEGER: 3
        1.3.6.1.2.1.43.11.1.1.5.1.4 = INTEGER: 3
        1.3.6.1.2.1.43.11.1.1.5.1.5 = INTEGER: 4
        1.3.6.1.2.1.43.11.1.1.6.1.1 = STRING: "Toner K"
        1.3.6.1.2.1.43.11.1.1.6.1.2 = STRING: "Toner C"
        1.3.6.1.2.1.43.11.1.1.6.1.3 = STRING: "Toner M"
        1.3.6.1.2.1.43.11.1.1.6.1.4 = STRING: "Toner Y"
        1.3.6.1.2.1.43.11.1.1.6.1.5 = STRING: "Waste Toner Bottle"
        1.3.6.1.2.1.43.11.1.1.7.1.1 = INTEGER: 19
        1.3.6.1.2.1.43.11.1.1.7.1.2 = INTEGER: 19
        1.3.6.1.2.1.43.11.1.1.7.1.3 = INTEGER: 19
        1.3.6.1.2.1.43.11.1.1.7.1.4 = INTEGER: 19
        1.3.6.1.2.1.43.11.1.1.7.1.5 = INTEGER: 19
        1.3.6.1.2.1.43.11.1.1.8.1.1 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.2 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.3 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.4 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.5 = INTEGER: -2
        1.3.6.1.2.1.43.11.1.1.9.1.1 = INTEGER: 70
        1.3.6.1.2.1.43.11.1.1.9.1.2 = INTEGER: 10
        1.3.6.1.2.1.43.11.1.1.9.1.3 = INTEGER: -3
        1.3.6.1.2.1.43.11.1.1.9.1.4 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.9.1.5 = INTEGER: -3
        1.3.6.1.2.1.43.12.1.1.4.1.1 = STRING: "black"
        1.3.6.1.2.1.43.12.1.1.4.1.2 = STRING: "cyan"
        1.3.6.1.2.1.43.12.1.1.4.1.3 = STRING: "magenta"
        1.3.6.1.2.1.43.12.1.1.4.1.4 = STRING: "yellow"
        """;

    /// <summary>
    /// Epson inkjet: ink cartridges with no colorant table (color from the description),
    /// a description padded with NULs, a maintenance box, out of ink and down.
    /// </summary>
    public const string Epson = """
        1.3.6.1.2.1.1.1.0 = STRING: "EPSON Built-in 11b/g/n Print Server"
        1.3.6.1.2.1.25.3.2.1.3.1 = STRING: "EPSON EM-C8100 Series"
        1.3.6.1.2.1.25.3.2.1.5.1 = INTEGER: 5
        1.3.6.1.2.1.25.3.5.1.1.1 = INTEGER: 1
        1.3.6.1.2.1.25.3.5.1.2.1 = HEX: 10
        1.3.6.1.2.1.43.10.2.1.4.1.1 = COUNTER32: 8812
        1.3.6.1.2.1.43.11.1.1.3.1.1 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.3.1.2 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.3.1.3 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.3.1.4 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.3.1.5 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.5.1.1 = INTEGER: 6
        1.3.6.1.2.1.43.11.1.1.5.1.2 = INTEGER: 6
        1.3.6.1.2.1.43.11.1.1.5.1.3 = INTEGER: 6
        1.3.6.1.2.1.43.11.1.1.5.1.4 = INTEGER: 6
        1.3.6.1.2.1.43.11.1.1.5.1.5 = INTEGER: 8
        1.3.6.1.2.1.43.11.1.1.6.1.1 = HEX: 426C61636B284B29000000
        1.3.6.1.2.1.43.11.1.1.6.1.2 = STRING: "Cyan(C)"
        1.3.6.1.2.1.43.11.1.1.6.1.3 = STRING: "Magenta(M)"
        1.3.6.1.2.1.43.11.1.1.6.1.4 = STRING: "Yellow(Y)"
        1.3.6.1.2.1.43.11.1.1.6.1.5 = STRING: "Maintenance Box"
        1.3.6.1.2.1.43.11.1.1.7.1.1 = INTEGER: 19
        1.3.6.1.2.1.43.11.1.1.7.1.5 = INTEGER: 19
        1.3.6.1.2.1.43.11.1.1.8.1.1 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.2 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.3 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.4 = INTEGER: 100
        1.3.6.1.2.1.43.11.1.1.8.1.5 = INTEGER: -2
        1.3.6.1.2.1.43.11.1.1.9.1.1 = INTEGER: 0
        1.3.6.1.2.1.43.11.1.1.9.1.2 = INTEGER: 54
        1.3.6.1.2.1.43.11.1.1.9.1.3 = INTEGER: 61
        1.3.6.1.2.1.43.11.1.1.9.1.4 = INTEGER: 102
        1.3.6.1.2.1.43.11.1.1.9.1.5 = INTEGER: 83
        """;

    /// <summary>Samsung mono laser: the cartridge chip serial is appended to the description.</summary>
    public const string Samsung = """
        1.3.6.1.2.1.1.1.0 = STRING: "Samsung M2020 Series; V3.00.01.00 MAR-01-2020;Engine V1.00.00;NIC V6.01.00;S/N SERIE-SAMSUNG"
        1.3.6.1.2.1.25.3.2.1.5.1 = INTEGER: 2
        1.3.6.1.2.1.25.3.5.1.1.1 = INTEGER: 5
        1.3.6.1.2.1.25.3.5.1.2.1 = HEX: 00
        1.3.6.1.2.1.43.10.2.1.4.1.1 = COUNTER32: 3021
        1.3.6.1.2.1.43.11.1.1.3.1.1 = INTEGER: 1
        1.3.6.1.2.1.43.11.1.1.5.1.1 = INTEGER: 3
        1.3.6.1.2.1.43.11.1.1.6.1.1 = STRING: "Black Toner S/N:CRUM-SERIE"
        1.3.6.1.2.1.43.11.1.1.8.1.1 = INTEGER: 1000
        1.3.6.1.2.1.43.11.1.1.9.1.1 = INTEGER: 125
        1.3.6.1.2.1.43.12.1.1.4.1.1 = STRING: "black"
        """;

    private static async Task<LecturaImpresora> Leer(string volcado, string id = "id-1")
    {
        var snmp = SnmpEnMemoria.Desde(volcado);
        return await LectorImpresora.LeerAsync(snmp, id, "192.168.30.50", new DateTime(2026, 12, 3, 14, 0, 0, DateTimeKind.Utc));
    }

    [Fact]
    public async Task Hp_un_toner_en_unidades()
    {
        var l = await Leer(Hp);
        Assert.True(l.Ok);
        Assert.Null(l.Error);
        Assert.Equal(Ahora, l.LeidaAt);
        Assert.Equal("HP LaserJet Pro M402dn", l.Modelo);
        Assert.Equal("PHBSERIE01", l.Serie);
        Assert.Equal(123456, l.ContadorPaginas);
        Assert.Equal("lista", l.Estado);
        Assert.Empty(l.Alertas);
        var s = Assert.Single(l.Suministros);
        Assert.Equal(1, s.Indice);
        Assert.Equal("Black Cartridge HP CF226A", s.Nombre);
        Assert.Equal("toner", s.Tipo);
        Assert.Equal("negro", s.Color);
        Assert.Equal(1800, s.Nivel);
        Assert.Equal(9000, s.Capacidad);
        Assert.Equal(20, s.Porcentaje);
    }

    [Fact]
    public async Task Ricoh_cuatro_colores_y_residuos()
    {
        var l = await Leer(Ricoh);
        Assert.True(l.Ok);
        Assert.Equal("RICOH IM C300 1.04", l.Modelo);
        Assert.Equal("SERIE-RICOH", l.Serie);
        Assert.Equal(45210, l.ContadorPaginas);
        Assert.Equal("imprimiendo", l.Estado); // printing wins over the warning
        Assert.Equal(["Poco papel"], l.Alertas);
        Assert.Equal(5, l.Suministros.Count);
        Assert.Equal([1, 2, 3, 4, 5], l.Suministros.Select(s => s.Indice));
        Assert.Equal(["negro", "cian", "magenta", "amarillo", null], l.Suministros.Select(s => s.Color));
        Assert.Equal(["toner", "toner", "toner", "toner", "residuos"], l.Suministros.Select(s => s.Tipo));
        Assert.Equal([70, 10, null, 0, null], l.Suministros.Select(s => s.Porcentaje));
        Assert.Equal([70, 10, -3, 0, -3], l.Suministros.Select(s => s.Nivel));
        Assert.Equal([100, 100, 100, 100, null], l.Suministros.Select(s => s.Capacidad));
        Assert.Equal("Waste Toner Bottle", l.Suministros[4].Nombre);
    }

    [Fact]
    public async Task Epson_tinta_color_por_descripcion_sin_tinta_y_detenida()
    {
        var l = await Leer(Epson);
        Assert.True(l.Ok);
        Assert.Equal("EPSON EM-C8100 Series", l.Modelo);
        Assert.Null(l.Serie);
        Assert.Equal("error", l.Estado); // hrDeviceStatus down(5)
        Assert.Equal(["Sin tinta"], l.Alertas);
        Assert.Equal(["Black(K)", "Cyan(C)", "Magenta(M)", "Yellow(Y)", "Maintenance Box"], l.Suministros.Select(s => s.Nombre));
        Assert.Equal(["tinta", "tinta", "tinta", "tinta", "residuos"], l.Suministros.Select(s => s.Tipo));
        Assert.Equal(["negro", "cian", "magenta", "amarillo", null], l.Suministros.Select(s => s.Color));
        // 102/100 is clamped; the box has max -2 but reports its unit as percent(19).
        Assert.Equal([0, 54, 61, 100, 83], l.Suministros.Select(s => s.Porcentaje));
        Assert.Null(l.Suministros[4].Capacidad);
    }

    [Fact]
    public async Task Samsung_quita_el_serial_del_cartucho_y_usa_sysDescr_como_modelo()
    {
        var l = await Leer(Samsung);
        Assert.True(l.Ok);
        Assert.Equal("Samsung M2020 Series", l.Modelo);
        Assert.Equal("calentando", l.Estado);
        var s = Assert.Single(l.Suministros);
        Assert.Equal("Black Toner", s.Nombre);
        Assert.Equal(13, s.Porcentaje); // 125/1000 = 12.5 -> 13
        Assert.Equal(1000, s.Capacidad);
    }

    [Fact]
    public async Task Suministros_bajo_otro_indice_de_dispositivo()
    {
        const string volcado = """
            1.3.6.1.2.1.1.1.0 = STRING: "Impresora X"
            1.3.6.1.2.1.25.3.2.1.3.1 = STRING: "Procesador"
            1.3.6.1.2.1.25.3.2.1.3.2 = STRING: "Modelo Real 2000"
            1.3.6.1.2.1.25.3.5.1.1.2 = INTEGER: 3
            1.3.6.1.2.1.25.3.5.1.2.2 = HEX: 2000
            1.3.6.1.2.1.43.11.1.1.3.2.7 = INTEGER: 3
            1.3.6.1.2.1.43.11.1.1.5.2.7 = INTEGER: 21
            1.3.6.1.2.1.43.11.1.1.6.2.7 = STRING: "Cartucho"
            1.3.6.1.2.1.43.11.1.1.8.2.7 = INTEGER: 200
            1.3.6.1.2.1.43.11.1.1.9.2.7 = INTEGER: 30
            1.3.6.1.2.1.43.12.1.1.4.2.3 = STRING: "magenta"
            """;
        var l = await Leer(volcado);
        Assert.Equal("Modelo Real 2000", l.Modelo);
        Assert.Equal("advertencia", l.Estado);
        Assert.Equal(["Poco tóner"], l.Alertas);
        var s = Assert.Single(l.Suministros);
        Assert.Equal(7, s.Indice);
        Assert.Equal("toner", s.Tipo);
        Assert.Equal("magenta", s.Color);
        Assert.Equal(15, s.Porcentaje);
    }

    [Fact]
    public async Task Impresora_sin_tabla_de_suministros()
    {
        var l = await Leer("1.3.6.1.2.1.1.1.0 = STRING: \"Algo\"");
        Assert.True(l.Ok);
        Assert.Equal("Algo", l.Modelo);
        Assert.Equal("desconocido", l.Estado);
        Assert.Empty(l.Suministros);
        Assert.Null(l.ContadorPaginas);
    }

    // ------------------------------------------------------------ mapping

    [Theory]
    [InlineData(1800L, 9000L, null, 20, 1800)]
    [InlineData(70L, 100L, null, 70, 70)]
    [InlineData(0L, 100L, null, 0, 0)]
    [InlineData(150L, 100L, null, 100, 150)]
    [InlineData(-3L, 100L, null, null, -3)]
    [InlineData(-3L, -2L, null, null, -3)]
    [InlineData(-1L, 100L, null, null, null)]
    [InlineData(-2L, 100L, null, null, null)]
    [InlineData(40L, -2L, null, null, 40)]
    [InlineData(40L, -2L, 19L, 40, 40)]
    [InlineData(40L, 0L, null, null, 40)]
    public void Porcentaje(long nivel, long maximo, long? unidad, int? porcentaje, int? nivelContrato)
    {
        Assert.Equal((porcentaje, nivelContrato), LectorImpresora.CalcularNivel(nivel, maximo, unidad));
    }

    [Theory]
    [InlineData(3, "toner")]
    [InlineData(21, "toner")]
    [InlineData(5, "tinta")]
    [InlineData(6, "tinta")]
    [InlineData(9, "tambor")]
    [InlineData(10, "tambor")]
    [InlineData(4, "residuos")]
    [InlineData(8, "residuos")]
    [InlineData(14, "residuos")]
    [InlineData(24, "residuos")]
    [InlineData(26, "residuos")]
    [InlineData(1, "otro")]
    [InlineData(2, "otro")]
    [InlineData(7, "otro")]
    [InlineData(15, "otro")]
    [InlineData(32, "otro")]
    [InlineData(99, "otro")]
    public void Tipo_de_suministro(int tipoMib, string tipo) => Assert.Equal(tipo, LectorImpresora.MapearTipo(tipoMib));

    [Theory]
    [InlineData("black", null, "negro")]
    [InlineData("K", null, "negro")]
    [InlineData("Cyan", null, "cian")]
    [InlineData("magenta", "Black Toner", "magenta")] // the colorant wins
    [InlineData(null, "Black Cartridge HP CF226A", "negro")]
    [InlineData(null, "Tóner negro", "negro")]
    [InlineData(null, "Cartucho cian", "cian")]
    [InlineData(null, "Light Magenta ink", "magenta")]
    [InlineData(null, "Toner Amarillo", "amarillo")]
    [InlineData(null, "Yellow(Y)", "amarillo")]
    [InlineData(null, "Toner (K)", "negro")]
    [InlineData(null, "Waste Toner Box", null)]
    [InlineData(null, "Cartridge CE278A", null)] // letters inside words do not count
    [InlineData("", "Fuser Kit", null)]
    [InlineData(null, null, null)]
    public void Color(string? colorante, string? descripcion, string? color) =>
        Assert.Equal(color, LectorImpresora.MapearColor(colorante, descripcion));

    [Theory]
    [InlineData(3, 2, "00", "lista")]
    [InlineData(4, 2, "00", "imprimiendo")]
    [InlineData(5, 2, "00", "calentando")]
    [InlineData(1, 2, "00", "desconocido")]
    [InlineData(2, null, "", "desconocido")]
    [InlineData(null, null, "", "desconocido")]
    [InlineData(3, 2, "20", "advertencia")]
    [InlineData(3, 3, "00", "advertencia")]
    [InlineData(1, 3, "0400", "advertencia")]
    [InlineData(4, 3, "80", "imprimiendo")]
    [InlineData(1, 5, "08", "error")]
    [InlineData(3, 5, "00", "error")]
    public void Estado(int? impresora, int? dispositivo, string bits, string estado) =>
        Assert.Equal(estado, LectorImpresora.MapearEstado(impresora, dispositivo, Convert.FromHexString(bits)));

    [Fact]
    public void Bits_de_error_a_alertas()
    {
        Assert.Empty(LectorImpresora.Alertas([]));
        Assert.Empty(LectorImpresora.Alertas([0x00, 0x00]));
        Assert.Equal(["Poco papel", "Sin papel", "Poco tóner", "Sin tóner", "Puerta abierta", "Atasco de papel", "Fuera de línea", "Servicio requerido"],
            LectorImpresora.Alertas([0xFF]));
        Assert.Equal(["Falta una bandeja de entrada", "Falta la bandeja de salida", "Falta un consumible", "Bandeja de salida casi llena",
                      "Bandeja de salida llena", "Bandeja de entrada vacía", "Mantenimiento preventivo vencido"],
            LectorImpresora.Alertas([0x00, 0xFE]));
        Assert.Equal(["Puerta abierta", "Atasco de papel"], LectorImpresora.Alertas([0x0C]));
        Assert.Equal(["Poca tinta", "Sin tinta"], LectorImpresora.Alertas([0x30], esTinta: true));
        Assert.Equal(["Falta un consumible"], LectorImpresora.Alertas([0x00, 0x20, 0x00]));
    }

    [Theory]
    [InlineData("HP LaserJet 400", "x", "HP LaserJet 400")]
    [InlineData("  RICOH  IM 430\u0000 ", null, "RICOH IM 430")]
    [InlineData(null, "Samsung M2020 Series; V3.00", "Samsung M2020 Series")]
    [InlineData("", "RICOH IM C300 1.04 / RICOH Network Printer", "RICOH IM C300 1.04")]
    [InlineData(null, null, null)]
    public void Modelo(string? hr, string? sys, string? modelo) => Assert.Equal(modelo, LectorImpresora.Modelo(hr, sys));

    // ------------------------------------------------------------ contract

    [Fact]
    public void Lectura_en_json_con_los_nombres_del_contrato()
    {
        var l = new LecturaImpresora
        {
            Id = "uuid", Ok = true, Error = null, LeidaAt = Ahora, Modelo = "HP LaserJet Pro M402dn", Serie = "PHB",
            ContadorPaginas = 123456, Estado = "lista", Alertas = ["Poco tóner"],
            Suministros = [new SuministroLectura { Indice = 1, Nombre = "Black Cartridge HP CF226A", Tipo = "toner", Color = "negro", Nivel = 1800, Capacidad = 9000, Porcentaje = 20 }],
        };
        var json = JsonSerializer.Serialize(new EnvioLecturas { Lecturas = [l] }, PortalClient.Json);
        Assert.Equal(
            "{\"lecturas\":[{\"id\":\"uuid\",\"ok\":true,\"error\":null,\"leida_at\":\"2026-12-03T14:00:00Z\",\"modelo\":\"HP LaserJet Pro M402dn\"," +
            "\"serie\":\"PHB\",\"contador_paginas\":123456,\"estado\":\"lista\",\"alertas\":[\"Poco t\\u00F3ner\"]," +
            "\"suministros\":[{\"indice\":1,\"nombre\":\"Black Cartridge HP CF226A\",\"tipo\":\"toner\",\"color\":\"negro\",\"nivel\":1800,\"capacidad\":9000,\"porcentaje\":20}]}]}",
            json);
    }

    [Fact]
    public void Lectura_fallida_en_json()
    {
        var json = JsonSerializer.Serialize(LectorImpresora.Fallida("uuid", "La impresora no respondió (192.168.30.50)", Ahora), PortalClient.Json);
        using var doc = JsonDocument.Parse(json);
        var r = doc.RootElement;
        Assert.False(r.GetProperty("ok").GetBoolean());
        Assert.Equal("La impresora no respondió (192.168.30.50)", r.GetProperty("error").GetString());
        Assert.Equal(JsonValueKind.Null, r.GetProperty("modelo").ValueKind);
        Assert.Equal(JsonValueKind.Null, r.GetProperty("contador_paginas").ValueKind);
        Assert.Equal(0, r.GetProperty("suministros").GetArrayLength());
        Assert.Equal(["id", "ok", "error", "leida_at", "modelo", "serie", "contador_paginas", "estado", "alertas", "suministros"],
            r.EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public void Lista_del_portal_se_lee_del_contrato()
    {
        const string json = """{ "intervalo_min": 30, "impresoras": [ { "id": "uuid", "ip": "192.168.30.50", "comunidad": "public", "leer_ya": true }, { "id": "b", "ip": "192.168.30.51", "comunidad": null, "leer_ya": false } ] }""";
        var r = JsonSerializer.Deserialize<RespuestaImpresoras>(json, PortalClient.Json)!;
        Assert.Equal(30, r.IntervaloMin);
        Assert.Equal(2, r.Impresoras.Count);
        Assert.Equal("uuid", r.Impresoras[0].Id);
        Assert.Equal("192.168.30.50", r.Impresoras[0].Ip);
        Assert.Equal("public", r.Impresoras[0].Comunidad);
        Assert.True(r.Impresoras[0].LeerYa);
        Assert.False(r.Impresoras[1].LeerYa);
        Assert.True(JsonSerializer.Deserialize<RespuestaLecturas>("""{ "ok": true }""", PortalClient.Json)!.Ok);
    }

    // ------------------------------------------------------------ schedule

    private static RespuestaImpresoras Lista(int intervalo, params (string Id, bool LeerYa)[] p) => new()
    {
        IntervaloMin = intervalo,
        Impresoras = [.. p.Select(x => new ImpresoraPortal { Id = x.Id, Ip = "192.168.30.50", LeerYa = x.LeerYa })],
    };

    [Fact]
    public void Agenda_lee_las_nuevas_y_luego_cada_intervalo()
    {
        var agenda = new AgendaImpresoras();
        var t0 = new DateTime(2026, 12, 3, 8, 0, 0);
        Assert.Equal(["a", "b"], agenda.Pendientes(Lista(30, ("a", false), ("b", true)), t0).Select(p => p.Id));
        agenda.Marcar(["a", "b"], t0);
        Assert.Empty(agenda.Pendientes(Lista(30, ("a", false), ("b", false)), t0.AddMinutes(5)));
        Assert.Equal(["b"], agenda.Pendientes(Lista(30, ("a", false), ("b", true)), t0.AddMinutes(10)).Select(p => p.Id)); // edited
        Assert.Equal(["a", "b"], agenda.Pendientes(Lista(30, ("a", false), ("b", false)), t0.AddMinutes(29.5)).Select(p => p.Id));
    }

    [Theory]
    [InlineData(0, 30)]
    [InlineData(-5, 30)]
    [InlineData(1, 5)]
    [InlineData(60, 60)]
    [InlineData(100000, 1440)]
    public void Intervalo_razonable(int dado, int usado) => Assert.Equal(usado, AgendaImpresoras.Intervalo(dado));

    private sealed class PortalFalso(Func<HttpRequestMessage, string?, HttpResponseMessage> responder) : HttpMessageHandler
    {
        public List<(HttpMethod Metodo, string Ruta, string? Auth, string? Cuerpo)> Llamadas { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var cuerpo = request.Content is null ? null : await request.Content.ReadAsStringAsync(ct);
            Llamadas.Add((request.Method, request.RequestUri!.AbsolutePath, request.Headers.Authorization?.ToString(), cuerpo));
            return responder(request, cuerpo);
        }
    }

    private static HttpResponseMessage Json(string json, HttpStatusCode codigo = HttpStatusCode.OK) =>
        new(codigo) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    [Fact]
    public async Task Ciclo_pide_la_lista_lee_y_envia_en_un_lote()
    {
        var falla = false;
        var portal = new PortalFalso((req, _) => req.Method == HttpMethod.Get
            ? Json("""{ "intervalo_min": 30, "impresoras": [ { "id": "a", "ip": "192.168.30.50", "comunidad": "public", "leer_ya": true }, { "id": "b", "ip": "192.168.30.51", "comunidad": "otra", "leer_ya": false } ] }""")
            : falla ? Json("{}", HttpStatusCode.InternalServerError) : Json("""{ "ok": true }"""));
        using var cliente = new PortalClient("https://portal.test", "secreto-prueba", portal);
        var agenda = new AgendaImpresoras();
        var leidas = new List<(string Ip, string? Comunidad)>();
        Task<LecturaImpresora> Leer(ImpresoraPortal p, CancellationToken _)
        {
            lock (leidas) leidas.Add((p.Ip, p.Comunidad));
            return Task.FromResult(p.Id == "a"
                ? new LecturaImpresora { Id = "a", Ok = true, LeidaAt = Ahora, Estado = "lista" }
                : LectorImpresora.Fallida("b", "La impresora no respondió (192.168.30.51)", Ahora));
        }

        var r = await BucleImpresoras.CicloAsync(cliente, agenda, leer: Leer);
        Assert.NotNull(r);
        Assert.Equal(1, r.Leidas);
        Assert.Equal(1, r.SinRespuesta);
        Assert.Equal(2, leidas.Count);
        Assert.Contains(("192.168.30.51", "otra"), leidas);
        Assert.Equal(2, portal.Llamadas.Count);
        Assert.Equal((HttpMethod.Get, "/api/inventario-ti/agente/impresoras"), (portal.Llamadas[0].Metodo, portal.Llamadas[0].Ruta));
        Assert.Equal((HttpMethod.Post, "/api/inventario-ti/agente/impresoras/lecturas"), (portal.Llamadas[1].Metodo, portal.Llamadas[1].Ruta));
        Assert.All(portal.Llamadas, l => Assert.Equal("Bearer secreto-prueba", l.Auth));
        using (var doc = JsonDocument.Parse(portal.Llamadas[1].Cuerpo!))
            Assert.Equal(["a", "b"], doc.RootElement.GetProperty("lecturas").EnumerateArray().Select(x => x.GetProperty("id").GetString()));

        // "a" still says leer_ya in this fake list, "b" was read just now: only "a" again.
        leidas.Clear();
        await BucleImpresoras.CicloAsync(cliente, agenda, leer: Leer);
        Assert.Equal(new List<(string, string?)> { ("192.168.30.50", "public") }, leidas);

        // When the post fails nothing is marked as read, so the next cycle reads again.
        var agenda2 = new AgendaImpresoras();
        falla = true;
        await Assert.ThrowsAsync<HttpRequestException>(() => BucleImpresoras.CicloAsync(cliente, agenda2, leer: Leer));
        falla = false;
        leidas.Clear();
        await BucleImpresoras.CicloAsync(cliente, agenda2, leer: Leer);
        Assert.Equal(2, leidas.Count);
    }

    [Fact]
    public async Task Ciclo_sin_impresoras_pendientes_no_envia_nada()
    {
        var portal = new PortalFalso((_, _) => Json("""{ "intervalo_min": 30, "impresoras": [] }"""));
        using var cliente = new PortalClient("https://portal.test", "s", portal);
        Assert.Null(await BucleImpresoras.CicloAsync(cliente, new AgendaImpresoras()));
        Assert.Single(portal.Llamadas);
    }

    [Fact]
    public void Linea_de_la_ventana()
    {
        Assert.Equal("Impresoras: todavía no se han leído", Monitor.LineaImpresoras(null, null));
        Assert.Equal("Impresoras: 3 leídas, 1 sin respuesta, última lectura 09:05",
            Monitor.LineaImpresoras(new ResumenImpresoras(3, 1, new DateTime(2026, 12, 3, 9, 5, 0)), null));
        Assert.EndsWith("(error: El portal respondió 404)", Monitor.LineaImpresoras(null, "El portal respondió 404"));
        Assert.Contains("Impresoras:", Monitor.Dibujar(new EstadoMonitor()));
    }
}
