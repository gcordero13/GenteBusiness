namespace AccessAgent;

public enum EstadoAplicacion
{
    /// <summary>Applied in N3000 and on every touched controller.</summary>
    Aplicado,
    /// <summary>Rejected, or saved in N3000 but not uploaded everywhere: report ok=false.</summary>
    Error,
    /// <summary>Jet lock or writes disabled: report nothing, the portal offers it again.</summary>
    Pendiente,
}

public sealed record ResultadoCambio(EstadoAplicacion Estado, string? Error, PersonaContrato? Persona, string Detalle)
{
    public ResultadoAgente? ParaPortal(string id) => Estado == EstadoAplicacion.Pendiente
        ? null
        : new ResultadoAgente { Id = id, Ok = Estado == EstadoAplicacion.Aplicado, Error = Error, Persona = Estado == EstadoAplicacion.Aplicado ? Persona : null };
}

/// <summary>
/// Applies one portal change: validate, read the card on each touched
/// controller (0x5A, read-only), back up the .mdb once a day, write N3000 in
/// one transaction, then send the merged per-card privilege to each touched
/// controller.
/// </summary>
public sealed class Aplicador(N3000Db db, IControladoras controladoras, bool escrituraHabilitada)
{
    public async Task<ResultadoCambio> AplicarAsync(CambioPortal cambio, CancellationToken ct = default)
    {
        if (!escrituraHabilitada)
            return new ResultadoCambio(EstadoAplicacion.Pendiente, null, null, "Escritura deshabilitada");

        try
        {
            var catalogo = db.LeerCatalogo();
            Planificador.Validar(cambio, catalogo);
            var d = cambio.Datos;
            var tarjeta = (uint)d.Tarjeta;

            int? consumidorExistente = null;
            if (cambio.Tipo == TiposCambio.Nueva)
            {
                var existente = db.BuscarPorTarjeta(d.Tarjeta);
                if (existente is not null)
                {
                    // A retry of a "nueva" this agent already wrote (e.g. a controller did not answer the first time).
                    if (!db.CambioYaRegistrado(cambio.Id))
                        return Rechazo($"La tarjeta ya existe en N3000 ({existente.Nombre}).");
                    consumidorExistente = existente.Id;
                }
            }

            // Read-only: what each touched controller holds for this card now.
            var estados = new Dictionary<int, EstadoControladora>();
            foreach (var c in Planificador.ControladorasTocadas(d, catalogo))
            {
                try
                {
                    estados[c.N3kId] = new EstadoControladora(true, await controladoras.ConsultarPermisoAsync(c.Destino, tarjeta, ct));
                }
                catch (ControladoraSinRespuestaException)
                {
                    estados[c.N3kId] = EstadoControladora.SinRespuesta;
                }
            }

            db.RespaldarSiHaceFalta();

            var escrito = db.Aplicar(cambio, catalogo, (consumidor, despues) =>
            {
                var desde = DateOnly.FromDateTime(consumidor.Desde > DateTime.MinValue ? consumidor.Desde : DateTime.Today);
                var hasta = DateOnly.FromDateTime(consumidor.Hasta > DateTime.MinValue ? consumidor.Hasta : N3000Db.FinVigencia);
                var pin = consumidor.Pin is > 0 and <= 0xFFFFFF ? (uint)consumidor.Pin : WgProtocol.PinPorDefecto;
                return Planificador.Planificar(d, catalogo, tarjeta, desde, hasta, pin, despues, estados);
            }, consumidorExistente);

            var fallidas = new List<PlanControladora>();
            foreach (var p in escrito.Plan)
            {
                switch (p.Accion)
                {
                    case TipoAccion.SinRespuesta:
                        fallidas.Add(p);
                        break;
                    case TipoAccion.Agregar:
                        if (!await Intentar(() => controladoras.AgregarPermisoAsync(p.Controladora.Destino, p.Permiso!, ct))) fallidas.Add(p);
                        break;
                    case TipoAccion.Borrar:
                        if (!await Intentar(() => controladoras.BorrarPermisoAsync(p.Controladora.Destino, tarjeta, ct))) fallidas.Add(p);
                        break;
                }
            }

            var resumen = string.Join("; ", escrito.Plan.Select(p => Planificador.Describir(p, catalogo)));
            if (fallidas.Count == 0)
                return new ResultadoCambio(EstadoAplicacion.Aplicado, null, escrito.Persona, escrito.Bitacora);

            var error = "Guardado en N3000; no se pudo subir a " +
                        string.Join("; ", fallidas.Select(f => $"{PuertasDelCambio(d, catalogo, f.Controladora.N3kId)} ({f.Controladora.Ip})"));
            if (resumen.Length > 0) error += ". " + resumen;
            return new ResultadoCambio(EstadoAplicacion.Error, error, escrito.Persona, escrito.Bitacora);
        }
        catch (CambioRechazadoException ex)
        {
            return Rechazo(ex.Message);
        }
        catch (N3000OcupadaException ex)
        {
            return new ResultadoCambio(EstadoAplicacion.Pendiente, null, null, ex.Message);
        }
        catch (Exception ex) when (N3000Db.EsBloqueo(ex))
        {
            return new ResultadoCambio(EstadoAplicacion.Pendiente, null, null, "La base de datos de N3000 está bloqueada; se reintentará.");
        }
    }

    private static ResultadoCambio Rechazo(string mensaje) => new(EstadoAplicacion.Error, mensaje, null, mensaje);

    private static async Task<bool> Intentar(Func<Task<bool>> accion)
    {
        try
        {
            return await accion();
        }
        catch (ControladoraSinRespuestaException)
        {
            return false;
        }
    }

    private static string PuertasDelCambio(DatosCambio d, Catalogo catalogo, int controladoraId)
    {
        var nombres = d.AgregarLista.Select(a => a.PuertaId).Concat(d.QuitarLista)
            .Select(catalogo.PuertaGestionada)
            .Where(p => p is not null && p.ControladoraId == controladoraId)
            .Select(p => p!.Nombre)
            .Distinct()
            .ToList();
        return nombres.Count > 0 ? string.Join(", ", nombres) : catalogo.NombreControladora(controladoraId);
    }
}
