using System.Globalization;
using System.Text;

namespace AccessAgent;

// Minimal SNMP v2c (BER) for reading printers. READ-ONLY by construction:
// the only request PDUs that can be built are GetRequest and GetNextRequest.

/// <summary>An SNMP object identifier (e.g. 1.3.6.1.2.1.1.1.0), ordered lexicographically like a MIB walk.</summary>
public sealed class Oid : IComparable<Oid>, IEquatable<Oid>
{
    private readonly uint[] _arcos;

    public Oid(IEnumerable<uint> arcos)
    {
        _arcos = [.. arcos];
        if (_arcos.Length < 2 || _arcos[0] > 2 || (_arcos[0] < 2 && _arcos[1] >= 40))
            throw new ArgumentException("OID inválido: " + string.Join('.', _arcos));
    }

    public static Oid Parse(string texto)
    {
        var partes = texto.Trim().TrimStart('.').Split('.');
        var arcos = new uint[partes.Length];
        for (var i = 0; i < partes.Length; i++)
            if (!uint.TryParse(partes[i], NumberStyles.None, CultureInfo.InvariantCulture, out arcos[i]))
                throw new FormatException("OID inválido: " + texto);
        return new Oid(arcos);
    }

    public IReadOnlyList<uint> Arcos => _arcos;
    public int Longitud => _arcos.Length;

    public Oid Mas(params uint[] extra) => new([.. _arcos, .. extra]);

    public bool EmpiezaCon(Oid raiz)
    {
        if (raiz._arcos.Length > _arcos.Length) return false;
        for (var i = 0; i < raiz._arcos.Length; i++)
            if (_arcos[i] != raiz._arcos[i]) return false;
        return true;
    }

    /// <summary>The arcs after <paramref name="raiz"/> (the table index of a column value).</summary>
    public uint[] Sufijo(Oid raiz) => EmpiezaCon(raiz) ? _arcos[raiz._arcos.Length..] : [];

    public int CompareTo(Oid? otro)
    {
        if (otro is null) return 1;
        var n = Math.Min(_arcos.Length, otro._arcos.Length);
        for (var i = 0; i < n; i++)
            if (_arcos[i] != otro._arcos[i]) return _arcos[i].CompareTo(otro._arcos[i]);
        return _arcos.Length.CompareTo(otro._arcos.Length);
    }

    public bool Equals(Oid? otro) => otro is not null && _arcos.AsSpan().SequenceEqual(otro._arcos);
    public override bool Equals(object? obj) => obj is Oid o && Equals(o);
    public override int GetHashCode()
    {
        var h = new HashCode();
        foreach (var a in _arcos) h.Add(a);
        return h.ToHashCode();
    }
    public override string ToString() => string.Join('.', _arcos);
}

public enum TipoSnmp
{
    Integer, OctetString, Null, ObjectId, IpAddress, Counter32, Gauge32, TimeTicks, Opaque, Counter64,
    // v2c exception values
    NoSuchObject, NoSuchInstance, EndOfMibView,
}

/// <summary>One SNMP value as received.</summary>
public sealed class SnmpValor
{
    public TipoSnmp Tipo { get; }
    /// <summary>INTEGER (signed) or the unsigned types (Counter32/Gauge32/TimeTicks/Counter64).</summary>
    public long Numero { get; }
    public byte[] Bytes { get; }
    public Oid? ComoOid { get; }

    private SnmpValor(TipoSnmp tipo, long numero = 0, byte[]? bytes = null, Oid? oid = null)
    {
        Tipo = tipo;
        Numero = numero;
        Bytes = bytes ?? [];
        ComoOid = oid;
    }

    public static SnmpValor Entero(long n) => new(TipoSnmp.Integer, n);
    public static SnmpValor SinSigno(TipoSnmp tipo, long n) => new(tipo, n);
    public static SnmpValor Texto(string s) => new(TipoSnmp.OctetString, bytes: Encoding.UTF8.GetBytes(s));
    public static SnmpValor Octetos(byte[] b, TipoSnmp tipo = TipoSnmp.OctetString) => new(tipo, bytes: b);
    public static SnmpValor DeOid(Oid o) => new(TipoSnmp.ObjectId, oid: o);
    public static SnmpValor Especial(TipoSnmp tipo) => new(tipo);

    public bool EsExcepcion => Tipo is TipoSnmp.NoSuchObject or TipoSnmp.NoSuchInstance or TipoSnmp.EndOfMibView;

    public bool EsNumero => Tipo is TipoSnmp.Integer or TipoSnmp.Counter32 or TipoSnmp.Gauge32 or TipoSnmp.TimeTicks or TipoSnmp.Counter64;

    public long? ComoEntero() => EsNumero ? Numero : null;

    /// <summary>OCTET STRING as text: UTF-8 when valid, otherwise Latin-1; trailing NULs removed.</summary>
    public string? ComoTexto()
    {
        if (Tipo != TipoSnmp.OctetString) return null;
        var b = Bytes.AsSpan();
        while (b.Length > 0 && b[^1] == 0) b = b[..^1];
        try
        {
            return new UTF8Encoding(false, true).GetString(b);
        }
        catch (DecoderFallbackException)
        {
            return Encoding.Latin1.GetString(b);
        }
    }
}

public sealed record VarBind(Oid Oid, SnmpValor Valor);

/// <summary>A decoded SNMP message (only responses are expected).</summary>
public sealed record MensajeSnmp(int Version, string Comunidad, byte Pdu, int RequestId, int ErrorStatus, int ErrorIndex, IReadOnlyList<VarBind> VarBinds);

public sealed class SnmpException(string mensaje) : Exception(mensaje);

/// <summary>BER encoding/decoding for the subset of SNMP the agent needs.</summary>
public static class Ber
{
    // Universal / application tags.
    internal const byte TagInteger = 0x02, TagOctetString = 0x04, TagNull = 0x05, TagOid = 0x06, TagSequence = 0x30,
        TagIpAddress = 0x40, TagCounter32 = 0x41, TagGauge32 = 0x42, TagTimeTicks = 0x43, TagOpaque = 0x44, TagCounter64 = 0x46,
        TagNoSuchObject = 0x80, TagNoSuchInstance = 0x81, TagEndOfMibView = 0x82;

    // PDUs. Only the two read requests and the response exist here on purpose:
    // the agent never writes to a printer.
    public const byte PduGet = 0xA0;
    public const byte PduGetNext = 0xA1;
    public const byte PduRespuesta = 0xA2;

    public const int VersionV2c = 1;

    /// <summary>Builds a GetRequest or GetNextRequest. Any other PDU type is refused.</summary>
    public static byte[] Solicitud(byte pdu, string comunidad, int requestId, IReadOnlyList<Oid> oids, int version = VersionV2c)
    {
        if (pdu != PduGet && pdu != PduGetNext)
            throw new InvalidOperationException("El agente solo hace consultas de lectura SNMP (GET y GETNEXT).");
        if (oids.Count == 0) throw new ArgumentException("Se necesita al menos un OID.");
        var varbinds = new List<byte>();
        foreach (var oid in oids)
            varbinds.AddRange(Tlv(TagSequence, [.. Tlv(TagOid, CodificarOid(oid)), .. Tlv(TagNull, [])]));
        byte[] cuerpoPdu =
        [
            .. Tlv(TagInteger, CodificarEntero(requestId)),
            .. Tlv(TagInteger, CodificarEntero(0)),
            .. Tlv(TagInteger, CodificarEntero(0)),
            .. Tlv(TagSequence, [.. varbinds]),
        ];
        return Tlv(TagSequence,
        [
            .. Tlv(TagInteger, CodificarEntero(version)),
            .. Tlv(TagOctetString, Encoding.UTF8.GetBytes(comunidad)),
            .. Tlv(pdu, cuerpoPdu),
        ]);
    }

    // ------------------------------------------------------------ encoding

    internal static byte[] Tlv(byte tag, byte[] contenido) => [tag, .. CodificarLargo(contenido.Length), .. contenido];

    internal static byte[] CodificarLargo(int n)
    {
        if (n < 0) throw new ArgumentOutOfRangeException(nameof(n));
        if (n < 0x80) return [(byte)n];
        var bytes = new List<byte>();
        for (var v = n; v > 0; v >>= 8) bytes.Insert(0, (byte)(v & 0xFF));
        return [(byte)(0x80 | bytes.Count), .. bytes];
    }

    /// <summary>Minimal two's complement, big-endian.</summary>
    internal static byte[] CodificarEntero(long v)
    {
        var bytes = new List<byte>();
        while (true)
        {
            var b = (byte)(v & 0xFF);
            bytes.Insert(0, b);
            v >>= 8;
            if ((v == 0 && (b & 0x80) == 0) || (v == -1 && (b & 0x80) != 0)) break;
        }
        return [.. bytes];
    }

    /// <summary>Unsigned (Counter32/Gauge32/TimeTicks/Counter64): a leading 0x00 when the top bit is set.</summary>
    internal static byte[] CodificarSinSigno(ulong v)
    {
        var bytes = new List<byte>();
        do
        {
            bytes.Insert(0, (byte)(v & 0xFF));
            v >>= 8;
        } while (v > 0);
        if ((bytes[0] & 0x80) != 0) bytes.Insert(0, 0);
        return [.. bytes];
    }

    internal static byte[] CodificarOid(Oid oid)
    {
        var a = oid.Arcos;
        var salida = new List<byte>();
        Base128(salida, a[0] * 40 + a[1]);
        for (var i = 2; i < a.Count; i++) Base128(salida, a[i]);
        return [.. salida];
    }

    private static void Base128(List<byte> salida, uint v)
    {
        var grupo = new List<byte> { (byte)(v & 0x7F) };
        for (v >>= 7; v > 0; v >>= 7) grupo.Insert(0, (byte)(0x80 | (v & 0x7F)));
        salida.AddRange(grupo);
    }

    /// <summary>Encodes one value (used by the tests' fake printer and to round-trip).</summary>
    internal static byte[] CodificarValor(SnmpValor v) => v.Tipo switch
    {
        TipoSnmp.Integer => Tlv(TagInteger, CodificarEntero(v.Numero)),
        TipoSnmp.OctetString => Tlv(TagOctetString, v.Bytes),
        TipoSnmp.Null => Tlv(TagNull, []),
        TipoSnmp.ObjectId => Tlv(TagOid, CodificarOid(v.ComoOid!)),
        TipoSnmp.IpAddress => Tlv(TagIpAddress, v.Bytes),
        TipoSnmp.Counter32 => Tlv(TagCounter32, CodificarSinSigno((ulong)v.Numero)),
        TipoSnmp.Gauge32 => Tlv(TagGauge32, CodificarSinSigno((ulong)v.Numero)),
        TipoSnmp.TimeTicks => Tlv(TagTimeTicks, CodificarSinSigno((ulong)v.Numero)),
        TipoSnmp.Opaque => Tlv(TagOpaque, v.Bytes),
        TipoSnmp.Counter64 => Tlv(TagCounter64, CodificarSinSigno((ulong)v.Numero)),
        TipoSnmp.NoSuchObject => Tlv(TagNoSuchObject, []),
        TipoSnmp.NoSuchInstance => Tlv(TagNoSuchInstance, []),
        TipoSnmp.EndOfMibView => Tlv(TagEndOfMibView, []),
        _ => throw new ArgumentOutOfRangeException(nameof(v)),
    };

    // ------------------------------------------------------------ decoding

    /// <summary>Decodes a whole SNMP message. Throws FormatException when malformed.</summary>
    public static MensajeSnmp Parsear(byte[] datos)
    {
        var pos = 0;
        var (tag, ini, largo) = LeerTlv(datos, ref pos, datos.Length);
        if (tag != TagSequence) throw new FormatException("El mensaje SNMP no empieza con SEQUENCE.");
        var fin = ini + largo;
        pos = ini;
        var version = (int)LeerEntero(datos, ref pos, fin);
        var comunidad = Encoding.UTF8.GetString(LeerPrimitivo(datos, ref pos, fin, TagOctetString));
        var (pdu, iniPdu, largoPdu) = LeerTlv(datos, ref pos, fin);
        if ((pdu & 0xE0) != 0xA0) throw new FormatException($"PDU SNMP inesperada 0x{pdu:X2}.");
        var finPdu = iniPdu + largoPdu;
        pos = iniPdu;
        var requestId = (int)LeerEntero(datos, ref pos, finPdu);
        var errorStatus = (int)LeerEntero(datos, ref pos, finPdu);
        var errorIndex = (int)LeerEntero(datos, ref pos, finPdu);
        var (tagLista, iniLista, largoLista) = LeerTlv(datos, ref pos, finPdu);
        if (tagLista != TagSequence) throw new FormatException("Lista de variables SNMP inválida.");
        var finLista = iniLista + largoLista;
        pos = iniLista;
        var varbinds = new List<VarBind>();
        while (pos < finLista)
        {
            var (tagVb, iniVb, largoVb) = LeerTlv(datos, ref pos, finLista);
            if (tagVb != TagSequence) throw new FormatException("Variable SNMP inválida.");
            var finVb = iniVb + largoVb;
            var p = iniVb;
            var oid = DecodificarOid(LeerPrimitivo(datos, ref p, finVb, TagOid));
            var valor = LeerValor(datos, ref p, finVb);
            varbinds.Add(new VarBind(oid, valor));
            pos = finVb;
        }
        return new MensajeSnmp(version, comunidad, pdu, requestId, errorStatus, errorIndex, varbinds);
    }

    private static (byte Tag, int Inicio, int Largo) LeerTlv(byte[] d, ref int pos, int fin)
    {
        if (pos + 2 > fin) throw new FormatException("Mensaje SNMP truncado.");
        var tag = d[pos++];
        int largo = d[pos++];
        if ((largo & 0x80) != 0)
        {
            var n = largo & 0x7F;
            if (n is 0 or > 3 || pos + n > fin) throw new FormatException("Largo BER inválido.");
            largo = 0;
            for (var i = 0; i < n; i++) largo = (largo << 8) | d[pos++];
        }
        if (pos + largo > fin) throw new FormatException("Mensaje SNMP truncado.");
        var inicio = pos;
        pos += largo;
        return (tag, inicio, largo);
    }

    private static byte[] LeerPrimitivo(byte[] d, ref int pos, int fin, byte tagEsperado)
    {
        var (tag, ini, largo) = LeerTlv(d, ref pos, fin);
        if (tag != tagEsperado) throw new FormatException($"Se esperaba el tipo BER 0x{tagEsperado:X2} y llegó 0x{tag:X2}.");
        return d[ini..(ini + largo)];
    }

    private static long LeerEntero(byte[] d, ref int pos, int fin) => DecodificarEntero(LeerPrimitivo(d, ref pos, fin, TagInteger));

    internal static long DecodificarEntero(byte[] b)
    {
        if (b.Length is 0 or > 8) throw new FormatException("Entero BER inválido.");
        long v = (b[0] & 0x80) != 0 ? -1 : 0;
        foreach (var x in b) v = (v << 8) | x;
        return v;
    }

    internal static long DecodificarSinSigno(byte[] b)
    {
        if (b.Length == 0 || b.Length > 9 || (b.Length == 9 && b[0] != 0)) throw new FormatException("Entero sin signo BER inválido.");
        ulong v = 0;
        foreach (var x in b) v = (v << 8) | x;
        return v > long.MaxValue ? long.MaxValue : (long)v;
    }

    internal static Oid DecodificarOid(byte[] b)
    {
        if (b.Length == 0) throw new FormatException("OID BER vacío.");
        var arcos = new List<uint>();
        ulong v = 0;
        var primero = true;
        foreach (var x in b)
        {
            v = (v << 7) | (uint)(x & 0x7F);
            if (v > uint.MaxValue) throw new FormatException("OID BER fuera de rango.");
            if ((x & 0x80) != 0) continue;
            if (primero)
            {
                var a = v < 40 ? 0u : v < 80 ? 1u : 2u;
                arcos.Add(a);
                arcos.Add((uint)(v - a * 40));
                primero = false;
            }
            else
            {
                arcos.Add((uint)v);
            }
            v = 0;
        }
        if ((b[^1] & 0x80) != 0) throw new FormatException("OID BER truncado.");
        return new Oid(arcos);
    }

    private static SnmpValor LeerValor(byte[] d, ref int pos, int fin)
    {
        var (tag, ini, largo) = LeerTlv(d, ref pos, fin);
        var c = d[ini..(ini + largo)];
        return tag switch
        {
            TagInteger => SnmpValor.Entero(DecodificarEntero(c)),
            TagOctetString => SnmpValor.Octetos(c),
            TagNull => SnmpValor.Especial(TipoSnmp.Null),
            TagOid => SnmpValor.DeOid(DecodificarOid(c)),
            TagIpAddress => SnmpValor.Octetos(c, TipoSnmp.IpAddress),
            TagCounter32 => SnmpValor.SinSigno(TipoSnmp.Counter32, DecodificarSinSigno(c)),
            TagGauge32 => SnmpValor.SinSigno(TipoSnmp.Gauge32, DecodificarSinSigno(c)),
            TagTimeTicks => SnmpValor.SinSigno(TipoSnmp.TimeTicks, DecodificarSinSigno(c)),
            TagOpaque => SnmpValor.Octetos(c, TipoSnmp.Opaque),
            TagCounter64 => SnmpValor.SinSigno(TipoSnmp.Counter64, DecodificarSinSigno(c)),
            TagNoSuchObject => SnmpValor.Especial(TipoSnmp.NoSuchObject),
            TagNoSuchInstance => SnmpValor.Especial(TipoSnmp.NoSuchInstance),
            TagEndOfMibView => SnmpValor.Especial(TipoSnmp.EndOfMibView),
            _ => throw new FormatException($"Tipo de valor SNMP no soportado 0x{tag:X2}."),
        };
    }
}
