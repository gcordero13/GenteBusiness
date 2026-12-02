using System.Net;
using System.Net.Sockets;

namespace AccessAgent;

/// <summary>Where a managed controller is reached.</summary>
public sealed record Destino(uint Sn, string Ip, int Puerto);

/// <summary>One request/reply pair, kept raw for the probe and the log.</summary>
public sealed record IntercambioWg(byte[] Solicitud, RespuestaWg Respuesta);

public sealed class ControladoraSinRespuestaException(Destino destino, string detalle)
    : Exception($"La controladora {destino.Sn} ({destino.Ip}) no respondió: {detalle}")
{
    public Destino Destino { get; } = destino;
}

public sealed class ControladoraNoPermitidaException(uint sn)
    : Exception($"La controladora {sn} no está en CONTROLADORAS_SN; el agente no le envía nada.")
{
    public uint Sn { get; } = sn;
}

/// <summary>What the apply step needs from the controllers (faked in tests).</summary>
public interface IControladoras
{
    /// <summary>0x5A, read-only. Null = the card is not on the controller. Throws when there is no answer.</summary>
    Task<PermisoTarjeta?> ConsultarPermisoAsync(Destino destino, uint tarjeta, CancellationToken ct = default);
    /// <summary>0x50 add/modify one card (all 4 doors at once). True when the controller confirms.</summary>
    Task<bool> AgregarPermisoAsync(Destino destino, PermisoTarjeta permiso, CancellationToken ct = default);
    /// <summary>0x52 delete one card's privilege. True when the controller confirms.</summary>
    Task<bool> BorrarPermisoAsync(Destino destino, uint tarjeta, CancellationToken ct = default);
    /// <summary>0x20, read-only.</summary>
    Task<bool> RespondeAsync(Destino destino, CancellationToken ct = default);
}

/// <summary>
/// UDP client for WG controllers. Refuses any serial number that is not in the
/// allowlist (CONTROLADORAS_SN) before anything is sent.
/// </summary>
public sealed class WgClient : IControladoras
{
    private readonly HashSet<uint> _permitidas;
    private readonly TimeSpan _espera;
    private readonly int _intentos;
    private static int _secuencia = Environment.TickCount & 0x7FFFFFFF;

    public WgClient(IEnumerable<uint> snPermitidas, TimeSpan? espera = null, int intentos = 3)
    {
        _permitidas = [.. snPermitidas];
        _espera = espera ?? TimeSpan.FromSeconds(2);
        _intentos = Math.Max(1, intentos);
    }

    public bool EsPermitida(uint sn) => _permitidas.Contains(sn);

    private static uint NuevaSecuencia() => (uint)Interlocked.Increment(ref _secuencia);

    public async Task<IntercambioWg> EstadoAsync(Destino destino, CancellationToken ct = default)
    {
        var seq = NuevaSecuencia();
        return await IntercambiarAsync(destino, WgProtocol.FnEstado, seq, s => WgProtocol.ConsultaEstado(s, seq), ct);
    }

    public async Task<IntercambioWg> ConsultarPermisoCrudoAsync(Destino destino, uint tarjeta, CancellationToken ct = default)
    {
        var seq = NuevaSecuencia();
        return await IntercambiarAsync(destino, WgProtocol.FnConsultarPermiso, seq, s => WgProtocol.ConsultaPermiso(s, seq, tarjeta), ct);
    }

    public async Task<PermisoTarjeta?> ConsultarPermisoAsync(Destino destino, uint tarjeta, CancellationToken ct = default)
    {
        var r = await ConsultarPermisoCrudoAsync(destino, tarjeta, ct);
        var permiso = WgProtocol.LeerPermiso(r.Respuesta);
        if (permiso is not null && permiso.Tarjeta != tarjeta)
            throw new ControladoraSinRespuestaException(destino, $"respondió otra tarjeta ({permiso.Tarjeta})");
        return permiso;
    }

    public async Task<bool> AgregarPermisoAsync(Destino destino, PermisoTarjeta permiso, CancellationToken ct = default)
    {
        var seq = NuevaSecuencia();
        var r = await IntercambiarAsync(destino, WgProtocol.FnAgregarPermiso, seq, s => WgProtocol.AgregarPermiso(s, seq, permiso), ct);
        return WgProtocol.LeerExito(r.Respuesta);
    }

    public async Task<bool> BorrarPermisoAsync(Destino destino, uint tarjeta, CancellationToken ct = default)
    {
        var seq = NuevaSecuencia();
        var r = await IntercambiarAsync(destino, WgProtocol.FnBorrarPermiso, seq, s => WgProtocol.BorrarPermiso(s, seq, tarjeta), ct);
        return WgProtocol.LeerExito(r.Respuesta);
    }

    public async Task<bool> RespondeAsync(Destino destino, CancellationToken ct = default)
    {
        try
        {
            await EstadoAsync(destino, ct);
            return true;
        }
        catch (ControladoraSinRespuestaException)
        {
            return false;
        }
    }

    private async Task<IntercambioWg> IntercambiarAsync(Destino destino, byte funcion, uint seq, Func<uint, byte[]> construir, CancellationToken ct)
    {
        if (!_permitidas.Contains(destino.Sn)) throw new ControladoraNoPermitidaException(destino.Sn);
        if (!IPAddress.TryParse(destino.Ip, out var ip))
            throw new ControladoraSinRespuestaException(destino, $"IP inválida \"{destino.Ip}\"");
        var solicitud = construir(destino.Sn);
        var punto = new IPEndPoint(ip, destino.Puerto > 0 ? destino.Puerto : WgProtocol.PuertoPorDefecto);

        using var udp = new UdpClient(AddressFamily.InterNetwork);
        string ultimoDetalle = "sin respuesta";
        for (var intento = 1; intento <= _intentos; intento++)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                await udp.SendAsync(solicitud, punto, ct);
            }
            catch (SocketException ex)
            {
                ultimoDetalle = ex.Message;
                continue;
            }

            using var limite = CancellationTokenSource.CreateLinkedTokenSource(ct);
            limite.CancelAfter(_espera);
            try
            {
                while (true)
                {
                    var recibido = await udp.ReceiveAsync(limite.Token);
                    var respuesta = WgProtocol.Parsear(recibido.Buffer, funcion, destino.Sn, seq);
                    if (respuesta is not null) return new IntercambioWg(solicitud, respuesta);
                    // Stale or foreign packet: keep waiting for ours until the timeout.
                }
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                ultimoDetalle = $"sin respuesta tras {_intentos} intentos de {_espera.TotalSeconds:0.#} s";
            }
            catch (SocketException ex)
            {
                // e.g. ICMP port unreachable surfaces as ConnectionReset on Windows.
                ultimoDetalle = ex.Message;
            }
        }
        throw new ControladoraSinRespuestaException(destino, ultimoDetalle);
    }
}
