using System.Buffers.Binary;
using System.Text;

namespace AccessAgent;

/// <summary>
/// One card's privilege as a WG controller stores it: validity dates and the
/// time profile of each of the 4 doors (0 = no access, 1 = always, 2..254 = profile id).
/// </summary>
public sealed record PermisoTarjeta(uint Tarjeta, DateOnly Desde, DateOnly Hasta, byte[] Puertas, uint Pin)
{
    public string PuertasTexto => Perfil.Texto(Puertas);
}

public static class Perfil
{
    public static string Texto(IReadOnlyList<byte> puertas) => "[" + string.Join(",", puertas) + "]";
}

/// <summary>A reply packet already checked for size, type, function and serial number.</summary>
public sealed record RespuestaWg(byte Funcion, uint Sn, uint Secuencia, byte[] Paquete);

/// <summary>
/// WG (Wiegand / Shenzhen Weigeng) "short packet" UDP protocol, port 60000.
/// 64-byte packets: [0]=0x17, [1]=function, [2..3]=0, [4..7]=controller SN
/// (uint32 LE), data from byte 8, [40..43]=sequence id (uint32 LE, echoed back).
///
/// Only four functions exist in this agent: status (read), query one card
/// (read), add/modify one card, delete one card. There is deliberately no
/// clear-all and no bulk upload: <see cref="Construir"/> refuses any other
/// function code.
/// </summary>
public static class WgProtocol
{
    public const int Largo = 64;
    public const byte Tipo = 0x17;
    public const int PuertoPorDefecto = 60000;

    public const byte FnEstado = 0x20;
    public const byte FnConsultarPermiso = 0x5A;
    public const byte FnAgregarPermiso = 0x50;
    public const byte FnBorrarPermiso = 0x52;

    /// <summary>The complete list of function codes this agent can ever put on the wire.</summary>
    public static readonly IReadOnlyList<byte> FuncionesPermitidas = [FnEstado, FnConsultarPermiso, FnAgregarPermiso, FnBorrarPermiso];

    public const int OffsetSecuencia = 40;
    public const uint PinPorDefecto = 345678;

    /// <summary>
    /// Builds a request. <paramref name="datos"/> goes at byte 8 and may span at
    /// most 32 bytes (up to the sequence id).
    /// </summary>
    public static byte[] Construir(byte funcion, uint sn, uint secuencia, ReadOnlySpan<byte> datos = default)
    {
        if (!FuncionesPermitidas.Contains(funcion))
            throw new InvalidOperationException($"Función WG 0x{funcion:X2} no permitida en este agente.");
        if (datos.Length > OffsetSecuencia - 8)
            throw new ArgumentException("Datos demasiado largos para un paquete WG.", nameof(datos));
        var p = new byte[Largo];
        p[0] = Tipo;
        p[1] = funcion;
        BinaryPrimitives.WriteUInt32LittleEndian(p.AsSpan(4, 4), sn);
        datos.CopyTo(p.AsSpan(8));
        BinaryPrimitives.WriteUInt32LittleEndian(p.AsSpan(OffsetSecuencia, 4), secuencia);
        return p;
    }

    public static byte[] ConsultaEstado(uint sn, uint secuencia) => Construir(FnEstado, sn, secuencia);

    public static byte[] ConsultaPermiso(uint sn, uint secuencia, uint tarjeta)
    {
        Span<byte> d = stackalloc byte[4];
        BinaryPrimitives.WriteUInt32LittleEndian(d, tarjeta);
        return Construir(FnConsultarPermiso, sn, secuencia, d);
    }

    public static byte[] AgregarPermiso(uint sn, uint secuencia, PermisoTarjeta permiso)
    {
        if (permiso.Puertas.Length != 4) throw new ArgumentException("El perfil debe tener 4 puertas.", nameof(permiso));
        if (permiso.Tarjeta == 0) throw new ArgumentException("Tarjeta 0 no es válida.", nameof(permiso));
        if (permiso.Pin > 0xFFFFFF) throw new ArgumentException("El PIN no cabe en 3 bytes.", nameof(permiso));
        foreach (var b in permiso.Puertas)
            if (b == 255) throw new ArgumentException("Franja 255 no es válida.", nameof(permiso));
        var d = new byte[19];
        BinaryPrimitives.WriteUInt32LittleEndian(d.AsSpan(0, 4), permiso.Tarjeta); // bytes 8..11
        FechaBcd(permiso.Desde).CopyTo(d, 4);                                      // 12..15
        FechaBcd(permiso.Hasta).CopyTo(d, 8);                                      // 16..19
        permiso.Puertas.CopyTo(d, 12);                                             // 20..23
        d[16] = (byte)(permiso.Pin & 0xFF);                                        // 24..26
        d[17] = (byte)((permiso.Pin >> 8) & 0xFF);
        d[18] = (byte)((permiso.Pin >> 16) & 0xFF);
        return Construir(FnAgregarPermiso, sn, secuencia, d);
    }

    public static byte[] BorrarPermiso(uint sn, uint secuencia, uint tarjeta)
    {
        if (tarjeta == 0) throw new ArgumentException("Tarjeta 0 no es válida.", nameof(tarjeta));
        Span<byte> d = stackalloc byte[4];
        BinaryPrimitives.WriteUInt32LittleEndian(d, tarjeta);
        return Construir(FnBorrarPermiso, sn, secuencia, d);
    }

    /// <summary>Checks a reply against the request it answers; null when it does not match.</summary>
    public static RespuestaWg? Parsear(ReadOnlySpan<byte> paquete, byte funcionEsperada, uint snEsperado, uint secuenciaEsperada)
    {
        if (paquete.Length != Largo || paquete[0] != Tipo || paquete[1] != funcionEsperada) return null;
        var sn = BinaryPrimitives.ReadUInt32LittleEndian(paquete.Slice(4, 4));
        if (sn != snEsperado) return null;
        var seq = BinaryPrimitives.ReadUInt32LittleEndian(paquete.Slice(OffsetSecuencia, 4));
        if (seq != secuenciaEsperada) return null;
        return new RespuestaWg(funcionEsperada, sn, seq, paquete.ToArray());
    }

    /// <summary>Reply to 0x5A (same layout as the 0x50 request). Null when the card is not on the controller.</summary>
    public static PermisoTarjeta? LeerPermiso(RespuestaWg r)
    {
        var p = r.Paquete;
        var tarjeta = BinaryPrimitives.ReadUInt32LittleEndian(p.AsSpan(8, 4));
        if (tarjeta == 0) return null;
        var desde = LeerFechaBcd(p.AsSpan(12, 4)) ?? DateOnly.MinValue;
        var hasta = LeerFechaBcd(p.AsSpan(16, 4)) ?? DateOnly.MinValue;
        var puertas = p.AsSpan(20, 4).ToArray();
        var pin = (uint)(p[24] | (p[25] << 8) | (p[26] << 16));
        return new PermisoTarjeta(tarjeta, desde, hasta, puertas, pin);
    }

    /// <summary>Reply to 0x50 / 0x52: byte 8 == 1 means success.</summary>
    public static bool LeerExito(RespuestaWg r) => r.Paquete[8] == 1;

    /// <summary>Best-effort reading of the 0x20 status reply (layout to be confirmed with the probe).</summary>
    public static string DescribirEstado(RespuestaWg r)
    {
        var p = r.Paquete;
        var indice = BinaryPrimitives.ReadUInt32LittleEndian(p.AsSpan(8, 4));
        var ultimaTarjeta = BinaryPrimitives.ReadUInt32LittleEndian(p.AsSpan(16, 4));
        var fechaRegistro = LeerFechaHoraBcd(p.AsSpan(20, 7));
        var hora = $"{Bcd(p[37]):00}:{Bcd(p[38]):00}:{Bcd(p[39]):00}";
        var fecha = $"20{Bcd(p[51]):00}-{Bcd(p[52]):00}-{Bcd(p[53]):00}";
        return $"últ. registro #{indice}, tarjeta {ultimaTarjeta}, fecha registro {fechaRegistro ?? "?"}, " +
               $"puertas (sensor) {p[28]},{p[29]},{p[30]},{p[31]}, error {p[36]}, reloj controladora {fecha} {hora} (a confirmar)";
    }

    public static byte[] FechaBcd(DateOnly fecha)
    {
        var y = fecha.Year;
        return [ABcd(y / 100), ABcd(y % 100), ABcd(fecha.Month), ABcd(fecha.Day)];
    }

    public static DateOnly? LeerFechaBcd(ReadOnlySpan<byte> b)
    {
        if (b.Length < 4) return null;
        for (var i = 0; i < 4; i++) if (!EsBcd(b[i])) return null;
        var y = Bcd(b[0]) * 100 + Bcd(b[1]);
        var m = Bcd(b[2]);
        var d = Bcd(b[3]);
        if (y < 1 || m < 1 || m > 12 || d < 1 || d > DateTime.DaysInMonth(y, m)) return null;
        return new DateOnly(y, m, d);
    }

    private static string? LeerFechaHoraBcd(ReadOnlySpan<byte> b)
    {
        var fecha = LeerFechaBcd(b[..4]);
        if (fecha is null) return null;
        return $"{fecha:yyyy-MM-dd} {Bcd(b[4]):00}:{Bcd(b[5]):00}:{Bcd(b[6]):00}";
    }

    public static byte ABcd(int valor)
    {
        if (valor is < 0 or > 99) throw new ArgumentOutOfRangeException(nameof(valor));
        return (byte)(((valor / 10) << 4) | (valor % 10));
    }

    public static int Bcd(byte b) => ((b >> 4) * 10) + (b & 0x0F);

    private static bool EsBcd(byte b) => (b >> 4) <= 9 && (b & 0x0F) <= 9;

    public static string Hex(ReadOnlySpan<byte> bytes)
    {
        var sb = new StringBuilder(bytes.Length * 3);
        for (var i = 0; i < bytes.Length; i++)
        {
            if (i > 0) sb.Append(i % 16 == 0 ? "\n" : " ");
            sb.Append(bytes[i].ToString("X2"));
        }
        return sb.ToString();
    }
}
