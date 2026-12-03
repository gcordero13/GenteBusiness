using System.Globalization;
using System.Text;

namespace AccessAgent;

/// <summary>
/// Compact text form of SNMP values, one per line: <c>oid = TIPO: valor</c>.
/// --probar-impresora prints it and the tests load canned printer answers from it.
/// </summary>
public static class VolcadoSnmp
{
    public static string Linea(Oid oid, SnmpValor v) => $"{oid} = {Valor(v)}";

    public static string Formatear(IEnumerable<KeyValuePair<Oid, SnmpValor>> valores) =>
        string.Join(Environment.NewLine, valores.Select(kv => Linea(kv.Key, kv.Value)));

    public static string Valor(SnmpValor v) => v.Tipo switch
    {
        TipoSnmp.Integer => "INTEGER: " + v.Numero.ToString(CultureInfo.InvariantCulture),
        TipoSnmp.Counter32 => "COUNTER32: " + v.Numero.ToString(CultureInfo.InvariantCulture),
        TipoSnmp.Gauge32 => "GAUGE32: " + v.Numero.ToString(CultureInfo.InvariantCulture),
        TipoSnmp.TimeTicks => "TIMETICKS: " + v.Numero.ToString(CultureInfo.InvariantCulture),
        TipoSnmp.Counter64 => "COUNTER64: " + v.Numero.ToString(CultureInfo.InvariantCulture),
        TipoSnmp.ObjectId => "OID: " + v.ComoOid,
        TipoSnmp.IpAddress => "IPADDRESS: " + string.Join('.', v.Bytes),
        TipoSnmp.Null => "NULL",
        TipoSnmp.Opaque => "OPAQUE: " + Convert.ToHexString(v.Bytes),
        TipoSnmp.OctetString => EsTextoLegible(v.Bytes, out var texto)
            ? "STRING: \"" + texto.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "\\r").Replace("\n", "\\n").Replace("\t", "\\t") + "\""
            : "HEX: " + Convert.ToHexString(v.Bytes),
        _ => v.Tipo.ToString().ToUpperInvariant(),
    };

    private static bool EsTextoLegible(byte[] b, out string texto)
    {
        texto = "";
        if (b.Length == 0) return true;
        try
        {
            texto = new UTF8Encoding(false, true).GetString(b);
        }
        catch (DecoderFallbackException)
        {
            return false;
        }
        return texto.All(c => c >= ' ' || c is '\r' or '\n' or '\t') && !texto.Contains('\u007F');
    }

    /// <summary>Parses the text form back (lines that are blank or start with # are skipped).</summary>
    public static SortedDictionary<Oid, SnmpValor> Parsear(string texto)
    {
        var r = new SortedDictionary<Oid, SnmpValor>();
        foreach (var bruta in texto.Split('\n'))
        {
            var linea = bruta.TrimEnd('\r').Trim();
            if (linea.Length == 0 || linea.StartsWith('#')) continue;
            var igual = linea.IndexOf(" = ", StringComparison.Ordinal);
            if (igual <= 0) throw new FormatException("Línea de volcado SNMP inválida: " + linea);
            var oid = Oid.Parse(linea[..igual]);
            var resto = linea[(igual + 3)..];
            var dosPuntos = resto.IndexOf(": ", StringComparison.Ordinal);
            var tipo = dosPuntos < 0 ? resto : resto[..dosPuntos];
            var valor = dosPuntos < 0 ? "" : resto[(dosPuntos + 2)..];
            r[oid] = tipo switch
            {
                "INTEGER" => SnmpValor.Entero(long.Parse(valor, CultureInfo.InvariantCulture)),
                "COUNTER32" => SnmpValor.SinSigno(TipoSnmp.Counter32, long.Parse(valor, CultureInfo.InvariantCulture)),
                "GAUGE32" => SnmpValor.SinSigno(TipoSnmp.Gauge32, long.Parse(valor, CultureInfo.InvariantCulture)),
                "TIMETICKS" => SnmpValor.SinSigno(TipoSnmp.TimeTicks, long.Parse(valor, CultureInfo.InvariantCulture)),
                "COUNTER64" => SnmpValor.SinSigno(TipoSnmp.Counter64, long.Parse(valor, CultureInfo.InvariantCulture)),
                "OID" => SnmpValor.DeOid(Oid.Parse(valor)),
                "IPADDRESS" => SnmpValor.Octetos([.. valor.Split('.').Select(byte.Parse)], TipoSnmp.IpAddress),
                "NULL" => SnmpValor.Especial(TipoSnmp.Null),
                "OPAQUE" => SnmpValor.Octetos(Convert.FromHexString(valor), TipoSnmp.Opaque),
                "HEX" => SnmpValor.Octetos(Convert.FromHexString(valor.Replace(" ", ""))),
                "STRING" => SnmpValor.Octetos(Encoding.UTF8.GetBytes(Desescapar(valor))),
                _ => throw new FormatException("Tipo SNMP desconocido en el volcado: " + tipo),
            };
        }
        return r;
    }

    private static string Desescapar(string valor)
    {
        if (valor.Length < 2 || valor[0] != '"' || valor[^1] != '"') return valor;
        var sb = new StringBuilder();
        for (var i = 1; i < valor.Length - 1; i++)
        {
            var c = valor[i];
            if (c != '\\' || i + 1 >= valor.Length - 1)
            {
                sb.Append(c);
                continue;
            }
            var s = valor[++i];
            sb.Append(s switch { 'n' => '\n', 'r' => '\r', 't' => '\t', _ => s });
        }
        return sb.ToString();
    }
}
