namespace AccessAgent;

public sealed class CambioRechazadoException(string mensaje) : Exception(mensaje);

/// <summary>A managed door the person holds in N3000 after the write.</summary>
public sealed record PermisoGestionado(int PuertaId, int FranjaId);

/// <summary>The 0x5A reading of the card on one controller, taken before anything is written.</summary>
public sealed record EstadoControladora(bool Respondio, PermisoTarjeta? Actual)
{
    public static readonly EstadoControladora SinRespuesta = new(false, null);
}

public enum TipoAccion
{
    /// <summary>Nothing to send.</summary>
    Ninguna,
    /// <summary>0x50 with the merged 4-door profile.</summary>
    Agregar,
    /// <summary>0x52: the change explicitly removed this controller's last doors.</summary>
    Borrar,
    /// <summary>0x5A got no answer, so nothing is written to this controller.</summary>
    SinRespuesta,
}

public sealed record PlanControladora(
    Controladora Controladora,
    TipoAccion Accion,
    /// <summary>For <see cref="TipoAccion.Agregar"/>: exactly what goes in the 0x50.</summary>
    PermisoTarjeta? Permiso,
    /// <summary>Door bytes on the controller before (null: card not there or no answer).</summary>
    byte[]? Antes,
    /// <summary>Door bytes the controller will hold after the action.</summary>
    byte[] Despues);

/// <summary>
/// Pure rules for turning a portal change into per-controller actions.
/// Hard rules (user, 2026-12-02):
///  - only managed doors (controllers in the allowlist) may appear in a change;
///  - 0x50 sets 4 doors at once, so the profile is merged: a door is 0 only if
///    the change explicitly lists it in <c>quitar</c>; otherwise it takes the
///    N3000 franja (after the write), otherwise whatever the controller holds now;
///  - 0x52 only when the change explicitly removed doors on that controller and
///    nothing is left there;
///  - controllers the change does not touch get nothing.
/// </summary>
public static class Planificador
{
    public const int FranjaSiempre = 1;
    public static readonly DateOnly HastaPorDefecto = new(2099, 12, 31);

    public static void Validar(CambioPortal cambio, Catalogo catalogo)
    {
        var d = cambio.Datos ?? throw new CambioRechazadoException("El cambio no trae datos.");
        if (string.IsNullOrWhiteSpace(cambio.Id)) throw new CambioRechazadoException("El cambio no trae id.");
        if (cambio.Tipo is not (TiposCambio.Nueva or TiposCambio.Puertas or TiposCambio.Retirar))
            throw new CambioRechazadoException($"Tipo de cambio desconocido: \"{cambio.Tipo}\".");
        if (d.Tarjeta <= 0 || d.Tarjeta > uint.MaxValue)
            throw new CambioRechazadoException($"Número de tarjeta inválido: {d.Tarjeta}.");

        var vistas = new HashSet<int>();
        foreach (var a in d.AgregarLista)
        {
            if (catalogo.PuertaGestionada(a.PuertaId) is null)
                throw new CambioRechazadoException($"La puerta {a.PuertaId} no pertenece a las controladoras gestionadas; no se aplica el cambio.");
            if (!vistas.Add(a.PuertaId))
                throw new CambioRechazadoException($"La puerta {a.PuertaId} aparece dos veces en agregar.");
            if (!catalogo.Franjas.ContainsKey(a.FranjaId) || a.FranjaId < 1 || a.FranjaId > 254)
                throw new CambioRechazadoException($"La franja {a.FranjaId} no existe en N3000.");
        }
        foreach (var q in d.QuitarLista)
        {
            if (catalogo.PuertaGestionada(q) is null)
                throw new CambioRechazadoException($"La puerta {q} no pertenece a las controladoras gestionadas; no se aplica el cambio.");
            if (vistas.Contains(q))
                throw new CambioRechazadoException($"La puerta {q} está a la vez en agregar y en quitar.");
        }

        switch (cambio.Tipo)
        {
            case TiposCambio.Nueva:
                if (string.IsNullOrWhiteSpace(d.Nombre)) throw new CambioRechazadoException("Falta el nombre de la persona.");
                if (d.GrupoId is null || !catalogo.Grupos.ContainsKey(d.GrupoId.Value))
                    throw new CambioRechazadoException($"El grupo {d.GrupoId} no existe en N3000.");
                if (d.QuitarLista.Count > 0) throw new CambioRechazadoException("Una tarjeta nueva no puede traer puertas a quitar.");
                break;
            case TiposCambio.Puertas:
                if (d.PersonaId is null) throw new CambioRechazadoException("La persona ya no existe en N3000 (falta persona_id).");
                break;
            case TiposCambio.Retirar:
                if (d.PersonaId is null) throw new CambioRechazadoException("La persona ya no existe en N3000 (falta persona_id).");
                if (d.AgregarLista.Count > 0) throw new CambioRechazadoException("Retirar no puede traer puertas a agregar.");
                break;
        }
    }

    /// <summary>Managed controllers that hold at least one door listed in agregar or quitar.</summary>
    public static IReadOnlyList<Controladora> ControladorasTocadas(DatosCambio datos, Catalogo catalogo)
    {
        var ids = datos.AgregarLista.Select(a => a.PuertaId).Concat(datos.QuitarLista)
            .Select(id => catalogo.PuertaGestionada(id) ?? throw new CambioRechazadoException($"La puerta {id} no pertenece a las controladoras gestionadas."))
            .Select(p => p.ControladoraId)
            .ToHashSet();
        return [.. catalogo.Controladoras.Where(c => ids.Contains(c.N3kId)).OrderBy(c => c.N3kId)];
    }

    /// <summary>
    /// Decides what to send to each touched controller.
    /// </summary>
    /// <param name="despues">The person's managed-door privileges in N3000 after the write.</param>
    /// <param name="estados">0x5A reading per touched controller id (missing = no answer).</param>
    public static IReadOnlyList<PlanControladora> Planificar(
        DatosCambio datos,
        Catalogo catalogo,
        uint tarjeta,
        DateOnly desde,
        DateOnly hasta,
        uint pin,
        IReadOnlyCollection<PermisoGestionado> despues,
        IReadOnlyDictionary<int, EstadoControladora> estados)
    {
        var quitar = datos.QuitarLista.ToHashSet();
        var plan = new List<PlanControladora>();
        foreach (var c in ControladorasTocadas(datos, catalogo))
        {
            var puertas = catalogo.PuertasDe(c.N3kId);
            if (!estados.TryGetValue(c.N3kId, out var estado) || !estado.Respondio)
            {
                plan.Add(new PlanControladora(c, TipoAccion.SinRespuesta, null, null, PerfilDb(puertas, despues)));
                continue;
            }

            var actual = estado.Actual;
            var antes = actual?.Puertas is { Length: 4 } a ? (byte[])a.Clone() : null;
            var perfil = new byte[4];
            var quitoAqui = false;
            for (var i = 0; i < 4; i++)
            {
                var puerta = puertas.FirstOrDefault(p => p.Numero == i + 1);
                if (puerta is not null && quitar.Contains(puerta.N3kId))
                {
                    perfil[i] = 0;
                    quitoAqui = true;
                    continue;
                }
                var enDb = puerta is null ? null : despues.FirstOrDefault(p => p.PuertaId == puerta.N3kId);
                if (enDb is not null)
                    perfil[i] = AByte(enDb.FranjaId);
                else if (antes is not null && antes[i] > 0)
                    perfil[i] = antes[i]; // never drop what the controller has unless explicitly removed
                else
                    perfil[i] = 0;
            }

            var tieneAlgo = perfil.Any(b => b > 0);
            if (tieneAlgo)
            {
                var inicio = desde;
                if (actual is not null && actual.Desde > DateOnly.MinValue && actual.Desde < inicio)
                    inicio = actual.Desde; // keep an earlier begin date the controller already has
                var permiso = new PermisoTarjeta(tarjeta, inicio, hasta, perfil, pin);
                plan.Add(new PlanControladora(c, TipoAccion.Agregar, permiso, antes, perfil));
            }
            else if (quitoAqui && actual is not null && !despues.Any(p => puertas.Any(x => x.N3kId == p.PuertaId)))
            {
                plan.Add(new PlanControladora(c, TipoAccion.Borrar, null, antes, perfil));
            }
            else
            {
                plan.Add(new PlanControladora(c, TipoAccion.Ninguna, null, antes, perfil));
            }
        }
        return plan;
    }

    public static byte AByte(int franjaId) =>
        franjaId is >= 1 and <= 254 ? (byte)franjaId : throw new CambioRechazadoException($"La franja {franjaId} no se puede enviar a la controladora.");

    private static byte[] PerfilDb(IReadOnlyList<Puerta> puertas, IReadOnlyCollection<PermisoGestionado> despues)
    {
        var perfil = new byte[4];
        foreach (var p in puertas)
        {
            var enDb = despues.FirstOrDefault(x => x.PuertaId == p.N3kId);
            if (enDb is not null && p.Numero is >= 1 and <= 4) perfil[p.Numero - 1] = AByte(enDb.FranjaId);
        }
        return perfil;
    }

    /// <summary>"Tecnologia/RRHH: antes [1,1,0,0] después [1,0,0,0]" for the log and the result.</summary>
    public static string Describir(PlanControladora p, Catalogo catalogo)
    {
        var nombre = catalogo.NombreControladora(p.Controladora.N3kId);
        return p.Accion switch
        {
            TipoAccion.SinRespuesta => $"{nombre}: sin respuesta, no se subió",
            TipoAccion.Borrar => $"{nombre}: antes {Texto(p.Antes)} después borrada",
            _ => $"{nombre}: antes {Texto(p.Antes)} después {Perfil.Texto(p.Despues)}",
        };
    }

    private static string Texto(byte[]? perfil) => perfil is null ? "[sin tarjeta]" : Perfil.Texto(perfil);
}
