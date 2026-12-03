using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace AccessAgent;

/// <summary>HTTPS calls to the portal's agent API (bearer ACCESS_AGENT_SECRET).</summary>
public sealed class PortalClient : IDisposable
{
    public const string RutaCambios = "/api/control-acceso/agente/cambios";
    public const string RutaResultado = "/api/control-acceso/agente/resultado";
    public const string RutaSnapshot = "/api/control-acceso/agente/snapshot";
    public const string RutaImpresoras = "/api/inventario-ti/agente/impresoras";
    public const string RutaLecturasImpresoras = "/api/inventario-ti/agente/impresoras/lecturas";

    public static readonly JsonSerializerOptions Json = new()
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        PropertyNameCaseInsensitive = false,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
    };

    private readonly HttpClient _http;

    public PortalClient(string portalUrl, string secreto, HttpMessageHandler? handler = null)
    {
        _http = handler is null ? new HttpClient() : new HttpClient(handler);
        _http.BaseAddress = new Uri(portalUrl.TrimEnd('/') + "/");
        _http.Timeout = TimeSpan.FromSeconds(60);
        _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secreto);
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("AgenteControlAcceso/" + Version);
    }

    public static string Version =>
        typeof(PortalClient).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "1.0.0";

    public async Task<List<CambioPortal>> ObtenerCambiosAsync(CancellationToken ct = default)
    {
        using var resp = await _http.GetAsync(RutaCambios.TrimStart('/'), ct);
        await Asegurar(resp, ct);
        var cuerpo = await resp.Content.ReadFromJsonAsync<RespuestaCambios>(Json, ct);
        return cuerpo?.Cambios ?? [];
    }

    public async Task EnviarResultadoAsync(ResultadoAgente resultado, CancellationToken ct = default)
    {
        using var resp = await _http.PostAsJsonAsync(RutaResultado.TrimStart('/'), resultado, Json, ct);
        await Asegurar(resp, ct);
    }

    public async Task<RespuestaSnapshot?> EnviarSnapshotAsync(SnapshotAgente snapshot, CancellationToken ct = default)
    {
        using var resp = await _http.PostAsJsonAsync(RutaSnapshot.TrimStart('/'), snapshot, Json, ct);
        await Asegurar(resp, ct);
        return await resp.Content.ReadFromJsonAsync<RespuestaSnapshot>(Json, ct);
    }

    public async Task<RespuestaImpresoras> ObtenerImpresorasAsync(CancellationToken ct = default)
    {
        using var resp = await _http.GetAsync(RutaImpresoras.TrimStart('/'), ct);
        await Asegurar(resp, ct);
        return await resp.Content.ReadFromJsonAsync<RespuestaImpresoras>(Json, ct) ?? new RespuestaImpresoras();
    }

    public async Task<RespuestaLecturas?> EnviarLecturasAsync(EnvioLecturas lecturas, CancellationToken ct = default)
    {
        using var resp = await _http.PostAsJsonAsync(RutaLecturasImpresoras.TrimStart('/'), lecturas, Json, ct);
        await Asegurar(resp, ct);
        return await resp.Content.ReadFromJsonAsync<RespuestaLecturas>(Json, ct);
    }

    private static async Task Asegurar(HttpResponseMessage resp, CancellationToken ct)
    {
        if (resp.IsSuccessStatusCode) return;
        var cuerpo = "";
        try { cuerpo = await resp.Content.ReadAsStringAsync(ct); } catch { /* ignore */ }
        if (cuerpo.Length > 200) cuerpo = cuerpo[..200];
        var motivo = (int)resp.StatusCode == 401 ? " (revise ACCESS_AGENT_SECRET)" : "";
        throw new HttpRequestException($"El portal respondió {(int)resp.StatusCode}{motivo} en {resp.RequestMessage?.RequestUri?.AbsolutePath}: {cuerpo}");
    }

    public void Dispose() => _http.Dispose();
}
