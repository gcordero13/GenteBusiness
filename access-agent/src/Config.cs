namespace AccessAgent;

/// <summary>
/// Settings from the <c>.env</c> file next to the exe (same convention as the
/// attendance agent). A process environment variable with the same name wins
/// over the file.
/// </summary>
public sealed class Config
{
    public string PortalUrl { get; init; } = "";
    public string Secret { get; init; } = "";
    public string MdbPath { get; init; } = "";
    public string DbPassword { get; init; } = "";
    /// <summary>The only controllers the agent may talk to (allowlist by serial number).</summary>
    public IReadOnlyList<uint> ControladorasSn { get; init; } = [];
    /// <summary>When false the agent fetches changes and sends snapshots but never applies a change.</summary>
    public bool EscrituraHabilitada { get; init; }

    public const string ArchivoEnv = ".env";

    /// <summary>Reads <c>.env</c> from <paramref name="carpeta"/> (default: the exe folder).</summary>
    public static Config Cargar(string? carpeta = null, bool requierePortal = true)
    {
        carpeta ??= AppContext.BaseDirectory;
        var ruta = Path.Combine(carpeta, ArchivoEnv);
        var valores = File.Exists(ruta)
            ? LeerEnv(File.ReadAllText(ruta))
            : new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var clave in Claves)
        {
            var delEntorno = Environment.GetEnvironmentVariable(clave);
            if (!string.IsNullOrWhiteSpace(delEntorno)) valores[clave] = delEntorno.Trim();
        }
        if (!File.Exists(ruta) && valores.Count == 0)
            throw new ConfigException($"No se encontró el archivo {ArchivoEnv} en {carpeta}. Cópielo junto al programa y complete sus valores.");
        return Desde(valores, requierePortal);
    }

    private static readonly string[] Claves =
        ["PORTAL_URL", "ACCESS_AGENT_SECRET", "N3K_MDB", "N3K_DB_PASSWORD", "CONTROLADORAS_SN", "ESCRITURA_HABILITADA"];

    /// <summary>Parses KEY=VALUE lines; blank lines and # comments are ignored, surrounding quotes removed.</summary>
    public static Dictionary<string, string> LeerEnv(string contenido)
    {
        var valores = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var linea in contenido.Split('\n'))
        {
            var texto = linea.Trim().TrimStart('﻿');
            if (texto.Length == 0 || texto.StartsWith('#')) continue;
            var igual = texto.IndexOf('=');
            if (igual <= 0) continue;
            var clave = texto[..igual].Trim();
            var valor = texto[(igual + 1)..].Trim();
            if (valor.Length >= 2 && ((valor[0] == '"' && valor[^1] == '"') || (valor[0] == '\'' && valor[^1] == '\'')))
                valor = valor[1..^1];
            valores[clave] = valor;
        }
        return valores;
    }

    public static Config Desde(IReadOnlyDictionary<string, string> valores, bool requierePortal = true)
    {
        string Requerido(string clave)
        {
            if (!valores.TryGetValue(clave, out var v) || string.IsNullOrWhiteSpace(v))
                throw new ConfigException($"Falta la variable {clave} en el archivo {ArchivoEnv}.");
            return v.Trim();
        }
        string Opcional(string clave) => valores.TryGetValue(clave, out var v) ? v.Trim() : "";

        var portal = requierePortal ? Requerido("PORTAL_URL") : Opcional("PORTAL_URL");
        var secreto = requierePortal ? Requerido("ACCESS_AGENT_SECRET") : Opcional("ACCESS_AGENT_SECRET");
        if (portal.Length > 0 && !Uri.TryCreate(portal, UriKind.Absolute, out _))
            throw new ConfigException("PORTAL_URL no es una dirección válida (ejemplo: https://gente-business.vercel.app).");

        return new Config
        {
            PortalUrl = portal.TrimEnd('/'),
            Secret = secreto,
            MdbPath = Requerido("N3K_MDB"),
            DbPassword = Requerido("N3K_DB_PASSWORD"),
            ControladorasSn = LeerSeriales(Requerido("CONTROLADORAS_SN")),
            EscrituraHabilitada = EsVerdadero(Opcional("ESCRITURA_HABILITADA")),
        };
    }

    public static IReadOnlyList<uint> LeerSeriales(string texto)
    {
        var lista = new List<uint>();
        foreach (var parte in texto.Split([',', ';', ' ', '\t'], StringSplitOptions.RemoveEmptyEntries))
        {
            if (!uint.TryParse(parte, out var sn) || sn == 0)
                throw new ConfigException($"CONTROLADORAS_SN contiene un valor inválido: \"{parte}\".");
            if (!lista.Contains(sn)) lista.Add(sn);
        }
        if (lista.Count == 0) throw new ConfigException("CONTROLADORAS_SN está vacía.");
        return lista;
    }

    public static bool EsVerdadero(string? texto) =>
        (texto ?? "").Trim().ToLowerInvariant() is "true" or "1" or "si" or "sí" or "yes";
}

public sealed class ConfigException(string mensaje) : Exception(mensaje);
