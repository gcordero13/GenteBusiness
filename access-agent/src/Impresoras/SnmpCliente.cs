using System.Net;
using System.Net.Sockets;

namespace AccessAgent;

/// <summary>
/// What the printer reader needs: read-only GET and GETNEXT. There is no write
/// operation on purpose (the agent never sends an SNMP SET).
/// </summary>
public interface IConsultaSnmp
{
    Task<IReadOnlyList<VarBind>> GetAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default);
    Task<IReadOnlyList<VarBind>> GetNextAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default);
}

public sealed class ImpresoraSinRespuestaException(string ip)
    : Exception($"La impresora no respondió ({ip})")
{
    public string Ip { get; } = ip;
}

public static class ConsultaSnmpExtensiones
{
    /// <summary>GETNEXT walk of everything under <paramref name="raiz"/>.</summary>
    public static async Task<IReadOnlyList<VarBind>> WalkAsync(this IConsultaSnmp snmp, Oid raiz, int maximo = 500, CancellationToken ct = default)
    {
        var lista = new List<VarBind>();
        var actual = raiz;
        while (lista.Count < maximo)
        {
            var r = await snmp.GetNextAsync([actual], ct);
            if (r.Count == 0) break;
            var vb = r[0];
            if (vb.Valor.EsExcepcion || !vb.Oid.EmpiezaCon(raiz) || vb.Oid.CompareTo(actual) <= 0) break;
            lista.Add(vb);
            actual = vb.Oid;
        }
        return lista;
    }

    /// <summary>GET of one OID; null when the printer does not have it.</summary>
    public static async Task<SnmpValor?> GetUnoAsync(this IConsultaSnmp snmp, Oid oid, CancellationToken ct = default)
    {
        var r = await snmp.GetAsync([oid], ct);
        return r.Count > 0 && !r[0].Valor.EsExcepcion && r[0].Valor.Tipo != TipoSnmp.Null ? r[0].Valor : null;
    }
}

/// <summary>SNMP v2c over UDP 161. Only GET and GETNEXT.</summary>
public sealed class SnmpCliente : IConsultaSnmp, IDisposable
{
    public const int PuertoSnmp = 161;
    private const int ErrorNoSuchName = 2;

    private readonly string _ip;
    private readonly string _comunidad;
    private readonly TimeSpan _espera;
    private readonly int _reintentos;
    private readonly IPEndPoint? _destino;
    private readonly UdpClient _udp = new(AddressFamily.InterNetwork);
    private static int _secuencia = Random.Shared.Next(1, 0x3FFFFFFF);

    public SnmpCliente(string ip, string comunidad = "public", TimeSpan? espera = null, int reintentos = 2, int puerto = PuertoSnmp)
    {
        _ip = ip;
        _comunidad = string.IsNullOrWhiteSpace(comunidad) ? "public" : comunidad;
        _espera = espera ?? TimeSpan.FromSeconds(2);
        _reintentos = Math.Max(0, reintentos);
        if (IPAddress.TryParse(ip, out var dir) && dir.AddressFamily == AddressFamily.InterNetwork)
            _destino = new IPEndPoint(dir, puerto);
    }

    public Task<IReadOnlyList<VarBind>> GetAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default) =>
        ConsultarAsync(Ber.PduGet, oids, ct);

    public Task<IReadOnlyList<VarBind>> GetNextAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default) =>
        ConsultarAsync(Ber.PduGetNext, oids, ct);

    private async Task<IReadOnlyList<VarBind>> ConsultarAsync(byte pdu, IReadOnlyList<Oid> oids, CancellationToken ct)
    {
        if (_destino is null) throw new SnmpException($"IP inválida \"{_ip}\"");
        var requestId = Interlocked.Increment(ref _secuencia) & 0x7FFFFFFF;
        var solicitud = Ber.Solicitud(pdu, _comunidad, requestId, oids);

        for (var intento = 0; intento <= _reintentos; intento++)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                await _udp.SendAsync(solicitud, _destino, ct);
            }
            catch (SocketException)
            {
                continue;
            }

            using var limite = CancellationTokenSource.CreateLinkedTokenSource(ct);
            limite.CancelAfter(_espera);
            try
            {
                while (true)
                {
                    var recibido = await _udp.ReceiveAsync(limite.Token);
                    MensajeSnmp m;
                    try { m = Ber.Parsear(recibido.Buffer); }
                    catch (FormatException) { continue; }
                    if (m.Pdu != Ber.PduRespuesta || m.RequestId != requestId) continue; // stale or foreign packet
                    return Interpretar(pdu, oids, m);
                }
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                // timeout: next attempt
            }
            catch (SocketException)
            {
                // ICMP port unreachable surfaces as ConnectionReset on Windows: wait out the attempt.
                try { await Task.Delay(_espera, ct); } catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
            }
        }
        throw new ImpresoraSinRespuestaException(_ip);
    }

    private static IReadOnlyList<VarBind> Interpretar(byte pdu, IReadOnlyList<Oid> oids, MensajeSnmp m)
    {
        if (m.ErrorStatus == 0) return m.VarBinds;
        // SNMPv1-style agents answer "noSuchName" instead of the v2c exception values.
        if (m.ErrorStatus == ErrorNoSuchName)
        {
            var especial = SnmpValor.Especial(pdu == Ber.PduGetNext ? TipoSnmp.EndOfMibView : TipoSnmp.NoSuchObject);
            return [.. oids.Select(o => new VarBind(o, especial))];
        }
        throw new SnmpException($"la impresora respondió el error SNMP {m.ErrorStatus}");
    }

    public void Dispose() => _udp.Dispose();
}

/// <summary>Keeps every value seen through it (for --probar-impresora).</summary>
public sealed class RegistroSnmp(IConsultaSnmp interno) : IConsultaSnmp
{
    public SortedDictionary<Oid, SnmpValor> Vistos { get; } = new();

    public async Task<IReadOnlyList<VarBind>> GetAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default) =>
        Guardar(await interno.GetAsync(oids, ct));

    public async Task<IReadOnlyList<VarBind>> GetNextAsync(IReadOnlyList<Oid> oids, CancellationToken ct = default) =>
        Guardar(await interno.GetNextAsync(oids, ct));

    private IReadOnlyList<VarBind> Guardar(IReadOnlyList<VarBind> r)
    {
        lock (Vistos)
            foreach (var vb in r)
                if (!vb.Valor.EsExcepcion) Vistos[vb.Oid] = vb.Valor;
        return r;
    }
}
