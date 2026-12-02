namespace AccessAgent;

/// <summary>A controller from t_b_Controller (only managed ones end up in <see cref="Catalogo"/>).</summary>
public sealed record Controladora(int N3kId, int Numero, uint Sn, string Ip, int Puerto, string? Zona)
{
    public Destino Destino => new(Sn, Ip, Puerto);
}

/// <summary>A door from t_b_Door.</summary>
public sealed record Puerta(int N3kId, int ControladoraId, int Numero, string Nombre, bool Habilitada);

/// <summary>
/// What the agent may touch: the controllers whose SN is in CONTROLADORAS_SN,
/// their doors, plus the reference lists needed to validate a change.
/// </summary>
public sealed class Catalogo
{
    public required IReadOnlyList<Controladora> Controladoras { get; init; }
    public required IReadOnlyList<Puerta> Puertas { get; init; }
    /// <summary>Valid time profiles: always 1 ("Cualquier hora") plus t_b_ControlSeg.</summary>
    public required IReadOnlyDictionary<int, string> Franjas { get; init; }
    public required IReadOnlyDictionary<int, string> Grupos { get; init; }

    public Puerta? PuertaGestionada(int puertaId) => Puertas.FirstOrDefault(p => p.N3kId == puertaId);
    public Controladora? ControladoraGestionada(int controladoraId) => Controladoras.FirstOrDefault(c => c.N3kId == controladoraId);
    public IReadOnlyList<Puerta> PuertasDe(int controladoraId) => [.. Puertas.Where(p => p.ControladoraId == controladoraId).OrderBy(p => p.Numero)];
    public IReadOnlyCollection<int> IdsControladoras => [.. Controladoras.Select(c => c.N3kId)];

    public string NombreControladora(int controladoraId)
    {
        var nombres = PuertasDe(controladoraId).Select(p => p.Nombre).ToList();
        return nombres.Count > 0 ? string.Join("/", nombres) : $"Controladora {controladoraId}";
    }
}
