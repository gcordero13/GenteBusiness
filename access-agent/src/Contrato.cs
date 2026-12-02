using System.Text.Json.Serialization;

namespace AccessAgent;

// JSON contract with the portal - must match exactly
// docs/superpowers/plans/2026-12-02-control-acceso.md ("Shared contract")
// and src/lib/controlAcceso/tipos.ts.

public static class TiposCambio
{
    public const string Nueva = "nueva";
    public const string Puertas = "puertas";
    public const string Retirar = "retirar";
}

public sealed class RespuestaCambios
{
    [JsonPropertyName("cambios")] public List<CambioPortal> Cambios { get; set; } = [];
}

public sealed class CambioPortal
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("tipo")] public string Tipo { get; set; } = "";
    [JsonPropertyName("creado_por")] public string? CreadoPor { get; set; }
    [JsonPropertyName("datos")] public DatosCambio Datos { get; set; } = new();
}

public sealed class DatosCambio
{
    [JsonPropertyName("tarjeta")] public long Tarjeta { get; set; }
    [JsonPropertyName("persona_id")] public int? PersonaId { get; set; }
    [JsonPropertyName("nombre")] public string? Nombre { get; set; }
    [JsonPropertyName("grupo_id")] public int? GrupoId { get; set; }
    [JsonPropertyName("agregar")] public List<PermisoPuerta>? Agregar { get; set; }
    [JsonPropertyName("quitar")] public List<int>? Quitar { get; set; }

    [JsonIgnore] public IReadOnlyList<PermisoPuerta> AgregarLista => Agregar ?? [];
    [JsonIgnore] public IReadOnlyList<int> QuitarLista => Quitar ?? [];
}

public sealed record PermisoPuerta(
    [property: JsonPropertyName("puerta_id")] int PuertaId,
    [property: JsonPropertyName("franja_id")] int FranjaId);

public sealed class ResultadoAgente
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("ok")] public bool Ok { get; set; }
    [JsonPropertyName("error")] public string? Error { get; set; }
    [JsonPropertyName("persona")] public PersonaContrato? Persona { get; set; }
}

public sealed class PersonaContrato
{
    [JsonPropertyName("n3k_id")] public int N3kId { get; set; }
    [JsonPropertyName("consumer_no")] public string? ConsumerNo { get; set; }
    [JsonPropertyName("nombre")] public string Nombre { get; set; } = "";
    [JsonPropertyName("tarjeta")] public long? Tarjeta { get; set; }
    [JsonPropertyName("grupo_id")] public int? GrupoId { get; set; }
    [JsonPropertyName("vigente_desde")] public string? VigenteDesde { get; set; }
    [JsonPropertyName("vigente_hasta")] public string? VigenteHasta { get; set; }
    [JsonPropertyName("permisos")] public List<PermisoPuerta> Permisos { get; set; } = [];
}

public sealed class ControladoraContrato
{
    [JsonPropertyName("n3k_id")] public int N3kId { get; set; }
    [JsonPropertyName("numero")] public int? Numero { get; set; }
    [JsonPropertyName("sn")] public long Sn { get; set; }
    [JsonPropertyName("ip")] public string? Ip { get; set; }
    [JsonPropertyName("zona")] public string? Zona { get; set; }
    [JsonPropertyName("responde")] public bool Responde { get; set; }
}

public sealed class PuertaContrato
{
    [JsonPropertyName("n3k_id")] public int N3kId { get; set; }
    [JsonPropertyName("controladora_id")] public int ControladoraId { get; set; }
    [JsonPropertyName("numero")] public int Numero { get; set; }
    [JsonPropertyName("nombre")] public string Nombre { get; set; } = "";
    [JsonPropertyName("habilitada")] public bool Habilitada { get; set; }
}

public sealed class CatalogoContrato
{
    [JsonPropertyName("n3k_id")] public int N3kId { get; set; }
    [JsonPropertyName("nombre")] public string Nombre { get; set; } = "";
}

public sealed class SnapshotAgente
{
    [JsonPropertyName("version")] public string Version { get; set; } = "";
    [JsonPropertyName("controladoras")] public List<ControladoraContrato> Controladoras { get; set; } = [];
    [JsonPropertyName("puertas")] public List<PuertaContrato> Puertas { get; set; } = [];
    [JsonPropertyName("franjas")] public List<CatalogoContrato> Franjas { get; set; } = [];
    [JsonPropertyName("grupos")] public List<CatalogoContrato> Grupos { get; set; } = [];
    [JsonPropertyName("personas")] public List<PersonaContrato> Personas { get; set; } = [];
}

public sealed class RespuestaSnapshot
{
    [JsonPropertyName("ok")] public bool Ok { get; set; }
    [JsonPropertyName("personas")] public int? Personas { get; set; }
}
