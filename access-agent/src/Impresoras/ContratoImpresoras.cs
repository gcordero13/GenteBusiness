using System.Text.Json.Serialization;

namespace AccessAgent;

// JSON contract with the portal for printers - must match exactly
// docs/superpowers/specs/2026-12-02-impresoras-toner-design.md ("Agent API").

public static class EstadosImpresora
{
    public const string Lista = "lista";
    public const string Imprimiendo = "imprimiendo";
    public const string Calentando = "calentando";
    public const string Advertencia = "advertencia";
    public const string Error = "error";
    public const string Desconocido = "desconocido";
}

public static class TiposSuministro
{
    public const string Toner = "toner";
    public const string Tinta = "tinta";
    public const string Tambor = "tambor";
    public const string Residuos = "residuos";
    public const string Otro = "otro";
}

public static class ColoresSuministro
{
    public const string Negro = "negro";
    public const string Cian = "cian";
    public const string Magenta = "magenta";
    public const string Amarillo = "amarillo";
}

/// <summary>GET /api/inventario-ti/agente/impresoras</summary>
public sealed class RespuestaImpresoras
{
    [JsonPropertyName("intervalo_min")] public int IntervaloMin { get; set; } = 30;
    [JsonPropertyName("impresoras")] public List<ImpresoraPortal> Impresoras { get; set; } = [];
}

public sealed class ImpresoraPortal
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("ip")] public string Ip { get; set; } = "";
    [JsonPropertyName("comunidad")] public string? Comunidad { get; set; } = "public";
    [JsonPropertyName("leer_ya")] public bool LeerYa { get; set; }
}

/// <summary>POST /api/inventario-ti/agente/impresoras/lecturas</summary>
public sealed class EnvioLecturas
{
    [JsonPropertyName("lecturas")] public List<LecturaImpresora> Lecturas { get; set; } = [];
}

public sealed class LecturaImpresora
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("ok")] public bool Ok { get; set; }
    [JsonPropertyName("error")] public string? Error { get; set; }
    /// <summary>UTC, ISO 8601 with Z (e.g. 2026-12-03T14:00:00Z).</summary>
    [JsonPropertyName("leida_at")] public string LeidaAt { get; set; } = "";
    [JsonPropertyName("modelo")] public string? Modelo { get; set; }
    [JsonPropertyName("serie")] public string? Serie { get; set; }
    [JsonPropertyName("contador_paginas")] public long? ContadorPaginas { get; set; }
    [JsonPropertyName("estado")] public string Estado { get; set; } = EstadosImpresora.Desconocido;
    [JsonPropertyName("alertas")] public List<string> Alertas { get; set; } = [];
    [JsonPropertyName("suministros")] public List<SuministroLectura> Suministros { get; set; } = [];
}

public sealed class SuministroLectura
{
    [JsonPropertyName("indice")] public int Indice { get; set; }
    [JsonPropertyName("nombre")] public string Nombre { get; set; } = "";
    [JsonPropertyName("tipo")] public string Tipo { get; set; } = TiposSuministro.Otro;
    [JsonPropertyName("color")] public string? Color { get; set; }
    [JsonPropertyName("nivel")] public int? Nivel { get; set; }
    [JsonPropertyName("capacidad")] public int? Capacidad { get; set; }
    [JsonPropertyName("porcentaje")] public int? Porcentaje { get; set; }
}

public sealed class RespuestaLecturas
{
    [JsonPropertyName("ok")] public bool Ok { get; set; }
}
