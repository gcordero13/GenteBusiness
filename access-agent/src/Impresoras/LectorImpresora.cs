using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace AccessAgent;

/// <summary>Standard OIDs read from a printer (RFC 3805 Printer-MIB + RFC 2790 Host-Resources).</summary>
public static class OidsImpresora
{
    public static readonly Oid SysDescr = Oid.Parse("1.3.6.1.2.1.1.1.0");
    public static readonly Oid HrDeviceDescr = Oid.Parse("1.3.6.1.2.1.25.3.2.1.3");
    public static readonly Oid HrDeviceStatus = Oid.Parse("1.3.6.1.2.1.25.3.2.1.5");
    public static readonly Oid HrPrinterStatus = Oid.Parse("1.3.6.1.2.1.25.3.5.1.1");
    public static readonly Oid HrPrinterDetectedErrorState = Oid.Parse("1.3.6.1.2.1.25.3.5.1.2");
    public static readonly Oid PrtGeneralSerialNumber = Oid.Parse("1.3.6.1.2.1.43.5.1.1.17");
    public static readonly Oid PrtMarkerLifeCount = Oid.Parse("1.3.6.1.2.1.43.10.2.1.4");
    public static readonly Oid PrtMarkerSuppliesColorantIndex = Oid.Parse("1.3.6.1.2.1.43.11.1.1.3");
    public static readonly Oid PrtMarkerSuppliesType = Oid.Parse("1.3.6.1.2.1.43.11.1.1.5");
    public static readonly Oid PrtMarkerSuppliesDescription = Oid.Parse("1.3.6.1.2.1.43.11.1.1.6");
    public static readonly Oid PrtMarkerSuppliesSupplyUnit = Oid.Parse("1.3.6.1.2.1.43.11.1.1.7");
    public static readonly Oid PrtMarkerSuppliesMaxCapacity = Oid.Parse("1.3.6.1.2.1.43.11.1.1.8");
    public static readonly Oid PrtMarkerSuppliesLevel = Oid.Parse("1.3.6.1.2.1.43.11.1.1.9");
    public static readonly Oid PrtMarkerColorantValue = Oid.Parse("1.3.6.1.2.1.43.12.1.1.4");

    /// <summary>Columns/tables walked (GETNEXT) on every reading.</summary>
    public static readonly Oid[] Recorridos =
    [
        HrPrinterStatus, HrPrinterDetectedErrorState, PrtGeneralSerialNumber, PrtMarkerLifeCount,
        PrtMarkerSuppliesColorantIndex, PrtMarkerSuppliesType, PrtMarkerSuppliesDescription,
        PrtMarkerSuppliesSupplyUnit, PrtMarkerSuppliesMaxCapacity, PrtMarkerSuppliesLevel, PrtMarkerColorantValue,
    ];
}

/// <summary>Reads one printer over SNMP (read-only) and builds the portal's reading.</summary>
public static class LectorImpresora
{
    public static string FormatoFecha(DateTime utc) =>
        utc.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    /// <summary>Never throws (except on cancellation): a printer that fails gives ok:false.</summary>
    public static async Task<LecturaImpresora> LeerAsync(IConsultaSnmp snmp, string id, string ip, DateTime? ahoraUtc = null, CancellationToken ct = default)
    {
        var leida = FormatoFecha(ahoraUtc ?? DateTime.UtcNow);
        try
        {
            var datos = await RecolectarAsync(snmp, ct);
            return Interpretar(datos, id, leida);
        }
        catch (ImpresoraSinRespuestaException)
        {
            return Fallida(id, $"La impresora no respondió ({ip})", leida);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            return Fallida(id, $"No se pudo leer la impresora ({ip}): {ex.Message}", leida);
        }
    }

    public static LecturaImpresora Fallida(string id, string error, string leidaAt) => new()
    {
        Id = id,
        Ok = false,
        Error = error,
        LeidaAt = leidaAt,
        Estado = EstadosImpresora.Desconocido,
    };

    /// <summary>The SNMP reads: one GET (also the "does it answer" check), the walks, then the printer's device row.</summary>
    public static async Task<SortedDictionary<Oid, SnmpValor>> RecolectarAsync(IConsultaSnmp snmp, CancellationToken ct = default)
    {
        var datos = new SortedDictionary<Oid, SnmpValor>();
        void Guardar(IEnumerable<VarBind> r)
        {
            foreach (var vb in r)
                if (!vb.Valor.EsExcepcion && vb.Valor.Tipo != TipoSnmp.Null) datos[vb.Oid] = vb.Valor;
        }

        Guardar(await snmp.GetAsync([OidsImpresora.SysDescr], ct));
        foreach (var raiz in OidsImpresora.Recorridos)
            Guardar(await snmp.WalkAsync(raiz, ct: ct));

        var indice = IndiceImpresora(datos);
        Guardar(await snmp.GetAsync([OidsImpresora.HrDeviceDescr.Mas(indice), OidsImpresora.HrDeviceStatus.Mas(indice)], ct));
        return datos;
    }

    /// <summary>hrDeviceIndex of the printer: the first row of hrPrinterTable (1 when there is none).</summary>
    public static uint IndiceImpresora(IReadOnlyDictionary<Oid, SnmpValor> datos)
    {
        var fila = datos.Keys.FirstOrDefault(o => o.EmpiezaCon(OidsImpresora.HrPrinterStatus) && o.Longitud > OidsImpresora.HrPrinterStatus.Longitud);
        return fila?.Sufijo(OidsImpresora.HrPrinterStatus)[0] ?? 1;
    }

    // ------------------------------------------------------------ parsing

    public static LecturaImpresora Interpretar(IReadOnlyDictionary<Oid, SnmpValor> datos, string id, string leidaAt)
    {
        var indice = IndiceImpresora(datos);
        var sysDescr = Texto(datos, OidsImpresora.SysDescr);
        var hrDescr = Texto(datos, OidsImpresora.HrDeviceDescr.Mas(indice));

        var estadoImpresora = (int?)Numero(datos, OidsImpresora.HrPrinterStatus.Mas(indice)) ?? (int?)PrimerNumero(datos, OidsImpresora.HrPrinterStatus);
        var estadoDispositivo = (int?)Numero(datos, OidsImpresora.HrDeviceStatus.Mas(indice));
        var bitsError = datos.TryGetValue(OidsImpresora.HrPrinterDetectedErrorState.Mas(indice), out var e) ? e.Bytes
            : Primero(datos, OidsImpresora.HrPrinterDetectedErrorState)?.Bytes ?? [];

        var suministros = Suministros(datos);
        var esTinta = suministros.Any(s => s.Tipo == TiposSuministro.Tinta) && suministros.All(s => s.Tipo != TiposSuministro.Toner);

        return new LecturaImpresora
        {
            Id = id,
            Ok = true,
            Error = null,
            LeidaAt = leidaAt,
            Modelo = Modelo(hrDescr, sysDescr),
            Serie = Vacio(Limpiar(Primero(datos, OidsImpresora.PrtGeneralSerialNumber)?.ComoTexto())),
            ContadorPaginas = PrimerNumero(datos, OidsImpresora.PrtMarkerLifeCount) is long c and >= 0 ? c : null,
            Estado = MapearEstado(estadoImpresora, estadoDispositivo, bitsError),
            Alertas = Alertas(bitsError, esTinta),
            Suministros = suministros,
        };
    }

    /// <summary>Supplies table rows of the first hrDeviceIndex found (vendors do not all use 1).</summary>
    public static List<SuministroLectura> Suministros(IReadOnlyDictionary<Oid, SnmpValor> datos)
    {
        var columnas = new[]
        {
            OidsImpresora.PrtMarkerSuppliesDescription, OidsImpresora.PrtMarkerSuppliesType,
            OidsImpresora.PrtMarkerSuppliesLevel, OidsImpresora.PrtMarkerSuppliesMaxCapacity,
        };
        var filas = new SortedSet<(uint Dispositivo, uint Indice)>();
        foreach (var col in columnas)
            foreach (var oid in datos.Keys)
            {
                var suf = oid.Sufijo(col);
                if (suf.Length == 2) filas.Add((suf[0], suf[1]));
            }
        if (filas.Count == 0) return [];
        var dispositivo = filas.Min.Dispositivo;

        var lista = new List<SuministroLectura>();
        foreach (var (_, i) in filas.Where(f => f.Dispositivo == dispositivo))
        {
            var descripcion = Limpiar(Texto(datos, OidsImpresora.PrtMarkerSuppliesDescription.Mas(dispositivo, i)));
            var tipoMib = (int?)Numero(datos, OidsImpresora.PrtMarkerSuppliesType.Mas(dispositivo, i)) ?? 2;
            var nivel = Numero(datos, OidsImpresora.PrtMarkerSuppliesLevel.Mas(dispositivo, i));
            var maximo = Numero(datos, OidsImpresora.PrtMarkerSuppliesMaxCapacity.Mas(dispositivo, i));
            var unidad = Numero(datos, OidsImpresora.PrtMarkerSuppliesSupplyUnit.Mas(dispositivo, i));
            var coloranteIdx = Numero(datos, OidsImpresora.PrtMarkerSuppliesColorantIndex.Mas(dispositivo, i));
            var colorante = coloranteIdx is > 0 and <= uint.MaxValue
                ? Limpiar(Texto(datos, OidsImpresora.PrtMarkerColorantValue.Mas(dispositivo, (uint)coloranteIdx.Value)))
                : null;
            var tipo = MapearTipo(tipoMib);
            var (porcentaje, nivelContrato) = CalcularNivel(nivel, maximo, unidad);
            lista.Add(new SuministroLectura
            {
                Indice = (int)Math.Min(i, int.MaxValue),
                Nombre = NombreSuministro(SinNumeroDeSerie(descripcion), tipo, i),
                Tipo = tipo,
                Color = MapearColor(colorante, descripcion),
                Nivel = nivelContrato,
                Capacidad = maximo is > 0 and <= int.MaxValue ? (int)maximo.Value : null,
                Porcentaje = porcentaje,
            });
        }
        return lista;
    }

    /// <summary>prtMarkerSuppliesSupplyUnit percent(19).</summary>
    public const int UnidadPorcentaje = 19;

    /// <summary>
    /// porcentaje = level*100/max (0..100) when max &gt; 0 and the level is known.
    /// Level -3 ("some remaining") keeps nivel -3 with no percentage; -1/-2 (other/unknown) give nulls.
    /// Quirk: a printer that reports its unit as percent(19) with an unknown max gives the level as the %.
    /// </summary>
    public static (int? Porcentaje, int? Nivel) CalcularNivel(long? nivel, long? maximo, long? unidad = null)
    {
        if (nivel is null) return (null, null);
        if (nivel == -3) return (null, -3);
        if (nivel < 0 || nivel > int.MaxValue) return (null, null);
        var n = (int)nivel.Value;
        if (maximo is not > 0) return (unidad == UnidadPorcentaje && n <= 100 ? n : null, n);
        var pct = (int)Math.Round(n * 100.0 / maximo.Value, MidpointRounding.AwayFromZero);
        return (Math.Clamp(pct, 0, 100), n);
    }

    /// <summary>PrtMarkerSuppliesTypeTC (RFC 3805) to the portal's tipo.</summary>
    public static string MapearTipo(int tipoMib) => tipoMib switch
    {
        3 or 21 => TiposSuministro.Toner,                  // toner, tonerCartridge
        5 or 6 => TiposSuministro.Tinta,                   // ink, inkCartridge
        9 or 10 => TiposSuministro.Tambor,                 // opc, developer
        4 or 8 or 14 or 24 or 26 => TiposSuministro.Residuos, // wasteToner, wasteInk, wasteWax, wasteWater, wastePaper
        _ => TiposSuministro.Otro,
    };

    private static readonly Dictionary<string, string> PalabrasColor = new(StringComparer.OrdinalIgnoreCase)
    {
        ["black"] = ColoresSuministro.Negro, ["negro"] = ColoresSuministro.Negro, ["k"] = ColoresSuministro.Negro,
        ["cyan"] = ColoresSuministro.Cian, ["cian"] = ColoresSuministro.Cian, ["c"] = ColoresSuministro.Cian,
        ["magenta"] = ColoresSuministro.Magenta, ["m"] = ColoresSuministro.Magenta,
        ["yellow"] = ColoresSuministro.Amarillo, ["amarillo"] = ColoresSuministro.Amarillo, ["y"] = ColoresSuministro.Amarillo,
    };

    private static readonly Regex Palabras = new(@"[\p{L}\p{N}]+", RegexOptions.Compiled);

    /// <summary>Color from the colorant name first, else from the supply description (whole words only).</summary>
    public static string? MapearColor(string? colorante, string? descripcion)
    {
        foreach (var texto in new[] { colorante, descripcion })
        {
            if (string.IsNullOrWhiteSpace(texto)) continue;
            foreach (Match m in Palabras.Matches(texto))
                if (PalabrasColor.TryGetValue(m.Value, out var color)) return color;
        }
        return null;
    }

    /// <summary>hrPrinterStatus + hrDeviceStatus + hrPrinterDetectedErrorState to the portal's estado.</summary>
    public static string MapearEstado(int? estadoImpresora, int? estadoDispositivo, byte[] bitsError)
    {
        var basico = estadoImpresora switch
        {
            3 => EstadosImpresora.Lista,
            4 => EstadosImpresora.Imprimiendo,
            5 => EstadosImpresora.Calentando,
            _ => EstadosImpresora.Desconocido,
        };
        if (estadoDispositivo == 5) return EstadosImpresora.Error; // hrDeviceStatus down(5)
        var hayAviso = bitsError.Any(b => b != 0) || estadoDispositivo == 3; // warning(3)
        if (hayAviso && basico is EstadosImpresora.Lista or EstadosImpresora.Desconocido) return EstadosImpresora.Advertencia;
        return basico;
    }

    /// <summary>hrPrinterDetectedErrorState bits (bit 0 = most significant bit of the first byte).</summary>
    private static readonly string[] TextosError =
    [
        "Poco papel",                       // 0 lowPaper
        "Sin papel",                        // 1 noPaper
        "Poco tóner",                       // 2 lowToner
        "Sin tóner",                        // 3 noToner
        "Puerta abierta",                   // 4 doorOpen
        "Atasco de papel",                  // 5 jammed
        "Fuera de línea",                   // 6 offline
        "Servicio requerido",               // 7 serviceRequested
        "Falta una bandeja de entrada",     // 8 inputTrayMissing
        "Falta la bandeja de salida",       // 9 outputTrayMissing
        "Falta un consumible",              // 10 markerSupplyMissing
        "Bandeja de salida casi llena",     // 11 outputNearFull
        "Bandeja de salida llena",          // 12 outputFull
        "Bandeja de entrada vacía",         // 13 inputTrayEmpty
        "Mantenimiento preventivo vencido", // 14 overduePreventMaint
    ];

    public static List<string> Alertas(byte[] bitsError, bool esTinta = false)
    {
        var lista = new List<string>();
        for (var bit = 0; bit < TextosError.Length; bit++)
        {
            var b = bit / 8;
            if (b >= bitsError.Length) break;
            if ((bitsError[b] & (0x80 >> (bit % 8))) == 0) continue;
            var texto = TextosError[bit];
            if (esTinta && bit == 2) texto = "Poca tinta";
            if (esTinta && bit == 3) texto = "Sin tinta";
            lista.Add(texto);
        }
        return lista;
    }

    // ------------------------------------------------------------ text helpers

    /// <summary>hrDeviceDescr of the printer, else the first part of sysDescr.</summary>
    public static string? Modelo(string? hrDeviceDescr, string? sysDescr)
    {
        var modelo = Vacio(Limpiar(hrDeviceDescr));
        if (modelo is not null) return modelo;
        var sys = Vacio(Limpiar(sysDescr));
        if (sys is null) return null;
        var corte = sys.IndexOfAny([';', ',', '/']);
        return Vacio(corte > 0 ? sys[..corte].Trim() : sys);
    }

    private static readonly Regex NumeroDeSerie = new(@"\s*S/N\s*:.*$", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>Samsung appends the cartridge chip serial ("Black Toner S/N:CRUM-...") to the description: not part of the name.</summary>
    public static string? SinNumeroDeSerie(string? descripcion) =>
        descripcion is null ? null : Vacio(NumeroDeSerie.Replace(descripcion, "").Trim());

    private static string NombreSuministro(string? descripcion, string tipo, uint indice)
    {
        if (!string.IsNullOrWhiteSpace(descripcion)) return descripcion;
        var nombre = tipo switch
        {
            TiposSuministro.Toner => "Tóner",
            TiposSuministro.Tinta => "Tinta",
            TiposSuministro.Tambor => "Tambor",
            TiposSuministro.Residuos => "Depósito de residuos",
            _ => "Consumible",
        };
        return $"{nombre} {indice}";
    }

    /// <summary>Control characters to spaces, whitespace collapsed, trimmed.</summary>
    public static string? Limpiar(string? texto)
    {
        if (texto is null) return null;
        var sb = new StringBuilder(texto.Length);
        var espacio = false;
        foreach (var c in texto)
        {
            if (char.IsControl(c) || char.IsWhiteSpace(c))
            {
                espacio = sb.Length > 0;
                continue;
            }
            if (espacio) sb.Append(' ');
            espacio = false;
            sb.Append(c);
        }
        return sb.ToString();
    }

    private static string? Vacio(string? s) => string.IsNullOrWhiteSpace(s) ? null : s;

    private static string? Texto(IReadOnlyDictionary<Oid, SnmpValor> d, Oid oid) =>
        d.TryGetValue(oid, out var v) ? v.ComoTexto() : null;

    private static long? Numero(IReadOnlyDictionary<Oid, SnmpValor> d, Oid oid) =>
        d.TryGetValue(oid, out var v) ? v.ComoEntero() : null;

    private static SnmpValor? Primero(IReadOnlyDictionary<Oid, SnmpValor> d, Oid raiz) =>
        d.Where(kv => kv.Key.EmpiezaCon(raiz) && kv.Key.Longitud > raiz.Longitud).OrderBy(kv => kv.Key).Select(kv => kv.Value).FirstOrDefault();

    private static long? PrimerNumero(IReadOnlyDictionary<Oid, SnmpValor> d, Oid raiz) => Primero(d, raiz)?.ComoEntero();
}
