namespace AccessAgent;

/// <summary>Which printers are due: <c>leer_ya</c> at once, the rest every <c>intervalo_min</c> (last read kept in memory).</summary>
public sealed class AgendaImpresoras
{
    /// <summary>A cycle runs every 5 minutes; this slack keeps a 30-minute interval from slipping to 35.</summary>
    private static readonly TimeSpan Holgura = TimeSpan.FromMinutes(1);

    private readonly Dictionary<string, DateTime> _ultima = [];

    public static int Intervalo(int minutos) => minutos <= 0 ? 30 : Math.Clamp(minutos, 5, 1440);

    public List<ImpresoraPortal> Pendientes(RespuestaImpresoras lista, DateTime ahora)
    {
        var intervalo = TimeSpan.FromMinutes(Intervalo(lista.IntervaloMin));
        return lista.Impresoras
            .Where(p => !string.IsNullOrWhiteSpace(p.Id) && !string.IsNullOrWhiteSpace(p.Ip))
            .Where(p => p.LeerYa || !_ultima.TryGetValue(p.Id, out var t) || ahora - t >= intervalo - Holgura)
            .GroupBy(p => p.Id).Select(g => g.First())
            .ToList();
    }

    /// <summary>Called once the readings reached the portal.</summary>
    public void Marcar(IEnumerable<string> ids, DateTime ahora)
    {
        foreach (var id in ids) _ultima[id] = ahora;
    }
}

/// <summary>Result of the last printer cycle, shown in the console window.</summary>
public sealed record ResumenImpresoras(int Leidas, int SinRespuesta, DateTime Hora);

/// <summary>
/// The printer loop: every 5 minutes asks the portal for the list, reads the due
/// printers over SNMP (read-only) and posts the readings in one batch. Runs on
/// its own task so it never delays the Control de acceso loop.
/// </summary>
public static class BucleImpresoras
{
    public static readonly TimeSpan Intervalo = TimeSpan.FromMinutes(5);
    private const int EnParalelo = 4;

    public static async Task EjecutarAsync(PortalClient portal, EstadoMonitor estado, CancellationToken ct = default)
    {
        var agenda = new AgendaImpresoras();
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var resumen = await CicloAsync(portal, agenda, ct);
                if (resumen is not null) estado.Impresoras = resumen;
                estado.ErrorImpresoras = null;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex)
            {
                estado.ErrorImpresoras = ex.Message;
            }
            try { await Task.Delay(Intervalo, ct); } catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>One cycle; null when no printer was due.</summary>
    public static async Task<ResumenImpresoras?> CicloAsync(PortalClient portal, AgendaImpresoras agenda, CancellationToken ct = default,
        Func<ImpresoraPortal, CancellationToken, Task<LecturaImpresora>>? leer = null)
    {
        leer ??= LeerAsync;
        var lista = await portal.ObtenerImpresorasAsync(ct);
        var ahora = DateTime.Now;
        var pendientes = agenda.Pendientes(lista, ahora);
        if (pendientes.Count == 0) return null;

        var lecturas = new LecturaImpresora[pendientes.Count];
        using var cupo = new SemaphoreSlim(EnParalelo);
        await Task.WhenAll(pendientes.Select(async (p, i) =>
        {
            await cupo.WaitAsync(ct);
            try { lecturas[i] = await leer(p, ct); }
            finally { cupo.Release(); }
        }));

        await portal.EnviarLecturasAsync(new EnvioLecturas { Lecturas = [.. lecturas] }, ct);
        agenda.Marcar(pendientes.Select(p => p.Id), ahora);
        return new ResumenImpresoras(lecturas.Count(l => l.Ok), lecturas.Count(l => !l.Ok), DateTime.Now);
    }

    public static async Task<LecturaImpresora> LeerAsync(ImpresoraPortal p, CancellationToken ct)
    {
        using var snmp = new SnmpCliente(p.Ip, p.Comunidad ?? "public");
        return await LectorImpresora.LeerAsync(snmp, p.Id, p.Ip, ct: ct);
    }
}
