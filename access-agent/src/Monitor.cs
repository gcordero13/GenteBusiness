using System.Globalization;

namespace AccessAgent;

/// <summary>State shown in the console window (same style as the attendance agent's monitor).</summary>
public sealed class EstadoMonitor
{
    public string PortalUrl { get; set; } = "";
    public bool EscrituraHabilitada { get; set; }
    public DateTime? UltimaConexion { get; set; }
    public DateTime? UltimoSnapshot { get; set; }
    public string? ResumenSnapshot { get; set; }
    public List<(string Nombre, string Ip, bool? Responde)> Controladoras { get; } = [];
    public LinkedList<string> Recientes { get; } = new();
    public string? UltimoError { get; set; }
    /// <summary>Written by the printer task, read by the window (whole-object swaps only).</summary>
    public ResumenImpresoras? Impresoras { get; set; }
    public string? ErrorImpresoras { get; set; }

    public void Registrar(string linea, DateTime ahora)
    {
        Recientes.AddFirst($"{ahora:yyyy-MM-dd HH:mm:ss}  {linea}");
        while (Recientes.Count > 15) Recientes.RemoveLast();
    }
}

public static class Monitor
{
    public const string Titulo = "=== Agente de Control de Acceso - Sanchez Business & Corp ===";

    public static string Dibujar(EstadoMonitor e)
    {
        var l = new List<string>
        {
            Titulo,
            $"Versión {PortalClient.Version}  ·  Portal: {e.PortalUrl}",
            e.EscrituraHabilitada
                ? "Escritura: HABILITADA (aplica los cambios del portal en N3000 y en las puertas)"
                : "Escritura deshabilitada (ESCRITURA_HABILITADA=false): los cambios quedan pendientes",
            $"Última conexión con el portal: {Hora(e.UltimaConexion)}",
            $"Último snapshot enviado: {Hora(e.UltimoSnapshot)}{(e.ResumenSnapshot is null ? "" : "  (" + e.ResumenSnapshot + ")")}",
        };
        l.Add(LineaImpresoras(e.Impresoras, e.ErrorImpresoras));
        if (e.UltimoError is not null) l.Add($"Último error: {e.UltimoError}");
        l.Add("");
        l.Add("Controladoras gestionadas:");
        if (e.Controladoras.Count == 0) l.Add("  (todavía no se han leído)");
        foreach (var (nombre, ip, responde) in e.Controladoras)
            l.Add($"  [{(responde switch { true => "✓", false => "x", null => "?" })}] {nombre} ({ip})");
        l.Add("");
        l.Add("Últimos cambios:");
        if (e.Recientes.Count == 0) l.Add("  (todavía no se ha recibido ningún cambio)");
        foreach (var r in e.Recientes) l.Add("  " + r);
        return string.Join(Environment.NewLine, l);
    }

    public static string LineaImpresoras(ResumenImpresoras? r, string? error)
    {
        var linea = r is null
            ? "Impresoras: todavía no se han leído"
            : $"Impresoras: {r.Leidas} leídas, {r.SinRespuesta} sin respuesta, última lectura {r.Hora.ToString("HH:mm", CultureInfo.InvariantCulture)}";
        return error is null ? linea : $"{linea}  (error: {error})";
    }

    private static string Hora(DateTime? t) => t?.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture) ?? "nunca";

    public static void Mostrar(string texto)
    {
        try
        {
            if (!Console.IsOutputRedirected) Console.Clear();
        }
        catch (IOException) { /* no console attached */ }
        Console.WriteLine(texto);
    }
}
