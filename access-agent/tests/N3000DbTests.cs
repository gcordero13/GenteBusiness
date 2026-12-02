using System.Data.OleDb;
using System.Text.Json;
using Xunit.Abstractions;

namespace AccessAgent.Tests;

public class N3000DbTests : IDisposable
{
    private readonly BaseDePrueba _base = new();
    private static readonly DateTime Ahora = new(2026, 12, 2, 10, 30, 15);
    private const uint SnTecnologia = 225011114;
    private const uint SnPresidencia = 223181853;

    public void Dispose() => _base.Dispose();

    private Aplicador Aplicador(ControladorasFalsas wg, bool escritura = true) => new(_base.Db(Ahora), wg, escritura);

    private static CambioPortal Cambio(string tipo, long tarjeta, int? persona = null, IEnumerable<(int, int)>? agregar = null, IEnumerable<int>? quitar = null,
        string? nombre = null, int? grupo = null, string id = "6f1c2d1e-0000-4000-8000-000000000001") => new()
    {
        Id = id,
        Tipo = tipo,
        CreadoPor = "Ana Pérez",
        Datos = new DatosCambio
        {
            Tarjeta = tarjeta,
            PersonaId = persona,
            Nombre = nombre,
            GrupoId = grupo,
            Agregar = [.. (agregar ?? []).Select(a => new PermisoPuerta(a.Item1, a.Item2))],
            Quitar = [.. quitar ?? []],
        },
    };

    private List<string> Bitacora() =>
        [.. _base.Consultar("SELECT f_EventDesc FROM t_s_wglog WHERE f_UserName = 'Agente Portal' ORDER BY f_RecID").Select(r => (string)r[0])];

    // ------------------------------------------------------------ snapshot

    [Fact]
    public void Snapshot_solo_trae_lo_gestionado_y_las_personas_en_alcance()
    {
        var s = _base.Db().LeerSnapshot("1.0.0", new Dictionary<int, bool> { [10] = true });

        Assert.Equal([5, 6, 9, 10, 17], s.Controladoras.Select(c => c.N3kId).Order());
        Assert.True(s.Controladoras.Single(c => c.N3kId == 10).Responde);
        Assert.False(s.Controladoras.Single(c => c.N3kId == 5).Responde);
        Assert.Equal("OFICINAS CORPORATIVAS\\SBC", s.Controladoras.Single(c => c.N3kId == 10).Zona);
        Assert.Equal(225011114, s.Controladoras.Single(c => c.N3kId == 10).Sn);
        Assert.Equal(8, s.Controladoras.Single(c => c.N3kId == 10).Numero);

        Assert.Equal([11, 12, 13, 14, 21, 22, 23, 24, 47, 48], s.Puertas.Select(p => p.N3kId).Order());
        Assert.False(s.Puertas.Single(p => p.N3kId == 48).Habilitada);

        Assert.Equal([(1, "Cualquier hora"), (2, "Franja 2")], s.Franjas.Select(f => (f.N3kId, f.Nombre)));
        Assert.Contains(s.Grupos, g => g.N3kId == 21 && g.Nombre == "COLABORADORES - TECNOLOGIA");

        // In scope: COLABORADORES groups (even without doors) + anyone holding a managed door.
        Assert.Equal([100, 101, 103, 104], s.Personas.Select(p => p.N3kId).Order());
        var ana = s.Personas.Single(p => p.N3kId == 100);
        Assert.Equal([new PermisoPuerta(23, 1)], ana.Permisos); // residential doors are not sent
        Assert.Equal("5000500050011150", ana.ConsumerNo);
        Assert.Equal(7700001, ana.Tarjeta);
        Assert.Equal(21, ana.GrupoId);
        Assert.Equal("2024-01-15", ana.VigenteDesde);
        Assert.Equal("2099-12-31", ana.VigenteHasta);
        Assert.Equal([new PermisoPuerta(13, 1), new PermisoPuerta(14, 2)], s.Personas.Single(p => p.N3kId == 103).Permisos);
        Assert.Empty(s.Personas.Single(p => p.N3kId == 101).Permisos);
    }

    [Fact]
    public void Snapshot_serializa_con_los_nombres_del_contrato()
    {
        var s = _base.Db().LeerSnapshot("1.0.0");
        var json = JsonSerializer.Serialize(s, PortalClient.Json);
        using var doc = JsonDocument.Parse(json);
        var raiz = doc.RootElement;
        Assert.Equal(["version", "controladoras", "puertas", "franjas", "grupos", "personas"], raiz.EnumerateObject().Select(p => p.Name));
        Assert.Equal(["n3k_id", "numero", "sn", "ip", "zona", "responde"], raiz.GetProperty("controladoras")[0].EnumerateObject().Select(p => p.Name));
        Assert.Equal(["n3k_id", "controladora_id", "numero", "nombre", "habilitada"], raiz.GetProperty("puertas")[0].EnumerateObject().Select(p => p.Name));
        Assert.Equal(["n3k_id", "nombre"], raiz.GetProperty("franjas")[0].EnumerateObject().Select(p => p.Name));
        Assert.Equal(["n3k_id", "consumer_no", "nombre", "tarjeta", "grupo_id", "vigente_desde", "vigente_hasta", "permisos"],
            raiz.GetProperty("personas")[0].EnumerateObject().Select(p => p.Name));
        var conPermiso = raiz.GetProperty("personas").EnumerateArray().First(p => p.GetProperty("permisos").GetArrayLength() > 0);
        Assert.Equal(["puerta_id", "franja_id"], conPermiso.GetProperty("permisos")[0].EnumerateObject().Select(p => p.Name));
    }

    [Fact]
    public void Los_cambios_del_portal_se_leen_del_contrato()
    {
        const string json = """
            { "cambios": [
              { "id": "uuid-1", "tipo": "nueva", "creado_por": "Nombre Apellido",
                "datos": { "tarjeta": 7711598, "nombre": "YIRAIDA FERMIN", "grupo_id": 21,
                           "agregar": [ { "puerta_id": 23, "franja_id": 1 } ], "quitar": [] } },
              { "id": "uuid-2", "tipo": "puertas", "creado_por": "X",
                "datos": { "tarjeta": 7711598, "persona_id": 11218, "agregar": [], "quitar": [ 24 ] } } ] }
            """;
        var r = JsonSerializer.Deserialize<RespuestaCambios>(json, PortalClient.Json)!;
        Assert.Equal(2, r.Cambios.Count);
        Assert.Equal("nueva", r.Cambios[0].Tipo);
        Assert.Equal(7711598, r.Cambios[0].Datos.Tarjeta);
        Assert.Null(r.Cambios[0].Datos.PersonaId);
        Assert.Equal(21, r.Cambios[0].Datos.GrupoId);
        Assert.Equal(new PermisoPuerta(23, 1), r.Cambios[0].Datos.AgregarLista.Single());
        Assert.Equal(11218, r.Cambios[1].Datos.PersonaId);
        Assert.Equal([24], r.Cambios[1].Datos.QuitarLista);

        var resultado = JsonSerializer.Serialize(new ResultadoAgente { Id = "uuid-1", Ok = true }, PortalClient.Json);
        Assert.Equal("""{"id":"uuid-1","ok":true,"error":null,"persona":null}""", resultado);
    }

    // ---------------------------------------------------------------- nueva

    [Fact]
    public async Task Nueva_crea_la_persona_con_los_valores_de_N3000_y_sube_a_la_puerta()
    {
        var wg = new ControladorasFalsas();
        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Nueva, 7711598, nombre: "  YIRAIDA FERMIN ", grupo: 21, agregar: [(23, 1), (24, 1)]));

        Assert.Equal(EstadoAplicacion.Aplicado, r.Estado);
        var fila = _base.Consultar("SELECT f_ConsumerID, f_ConsumerNO, f_ConsumerName, f_CardNO, f_GroupID, f_AttendEnabled, f_ShiftEnabled, f_DoorEnabled, " +
                                   "f_BeginYMD, f_EndYMD, f_PIN, f_PrivilegeTypeID FROM t_b_Consumer WHERE f_CardNO = 7711598").Single();
        var id = Convert.ToInt32(fila[0]);
        Assert.Equal("5000500050011152", fila[1]); // max 16-digit (…151) + 1; "123" and the 17-digit one are ignored
        Assert.Equal("YIRAIDA FERMIN", fila[2]);
        Assert.Equal(7711598m, Convert.ToDecimal(fila[3]));
        Assert.Equal(21, Convert.ToInt32(fila[4]));
        Assert.Equal(1, Convert.ToInt32(fila[5]));
        Assert.Equal(0, Convert.ToInt32(fila[6]));
        Assert.Equal(1, Convert.ToInt32(fila[7]));
        Assert.Equal(new DateTime(2026, 12, 2), Convert.ToDateTime(fila[8]));
        Assert.Equal(new DateTime(2099, 12, 31, 23, 59, 0), Convert.ToDateTime(fila[9]));
        Assert.Equal(345678, Convert.ToInt32(fila[10]));
        Assert.Equal(0, Convert.ToInt32(fila[11]));
        Assert.Equal(1, _base.ContarFilas("t_b_Consumer_Other", $"WHERE f_ConsumerID = {id}"));
        Assert.Equal([(23, 1), (24, 1)], _base.Privilegios(id));
        Assert.Equal([10, 10], _base.Consultar($"SELECT f_ControllerID FROM t_d_Privilege WHERE f_ConsumerID = {id}").Select(x => Convert.ToInt32(x[0])));
        Assert.Equal([1, 2], _base.Consultar($"SELECT f_DoorNO FROM t_d_Privilege WHERE f_ConsumerID = {id} ORDER BY f_DoorNO").Select(x => Convert.ToInt32(x[0])));

        Assert.Equal([$"5A {SnTecnologia}", $"50 {SnTecnologia}"], wg.Llamadas);
        var enviado = Assert.Single(wg.Agregados).Permiso;
        Assert.Equal(7711598u, enviado.Tarjeta);
        Assert.Equal(new byte[] { 1, 1, 0, 0 }, enviado.Puertas);
        Assert.Equal(new DateOnly(2026, 12, 2), enviado.Desde);
        Assert.Equal(new DateOnly(2099, 12, 31), enviado.Hasta);
        Assert.Equal(345678u, enviado.Pin);

        Assert.Equal(id, r.Persona!.N3kId);
        Assert.Equal("5000500050011152", r.Persona.ConsumerNo);
        Assert.Equal([new PermisoPuerta(23, 1), new PermisoPuerta(24, 1)], r.Persona.Permisos);
        var resultado = r.ParaPortal("x")!;
        Assert.True(resultado.Ok);
        Assert.Null(resultado.Error);

        var log = _base.Consultar("SELECT f_EventType, f_EventDesc, f_UserID, f_UserName, f_LogDateTime FROM t_s_wglog").Single();
        Assert.Equal("Information", log[0]);
        Assert.Equal("Agente Portal: nueva tarjeta 7711598 por Ana Pérez: +[Tecnologia, RRHH] -[]; Tecnologia/RRHH: antes [sin tarjeta] después [1,1,0,0]; " +
                     "cambio 6f1c2d1e-0000-4000-8000-000000000001", log[1]);
        Assert.Equal(0, Convert.ToInt32(log[2]));
        Assert.Equal("Agente Portal", log[3]);
        Assert.Equal(Ahora, Convert.ToDateTime(log[4]));
    }

    [Fact]
    public async Task Nueva_rechaza_una_tarjeta_que_ya_existe_sin_escribir_ni_enviar_nada()
    {
        var wg = new ControladorasFalsas();
        var antes = _base.ContarFilas("t_b_Consumer");
        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Nueva, 7700001, nombre: "OTRA", grupo: 21, agregar: [(23, 1)]));

        Assert.Equal(EstadoAplicacion.Error, r.Estado);
        Assert.Equal("La tarjeta ya existe en N3000 (ANA COLAB).", r.Error);
        Assert.Equal(antes, _base.ContarFilas("t_b_Consumer"));
        Assert.Empty(wg.Llamadas);
        Assert.Empty(Bitacora());
        Assert.False(r.ParaPortal("x")!.Ok);
    }

    [Fact]
    public void Nueva_tambien_rechaza_el_duplicado_dentro_de_la_transaccion()
    {
        var ex = Assert.Throws<CambioRechazadoException>(() => _base.Db(Ahora).Aplicar(
            Cambio(TiposCambio.Nueva, 7700005, nombre: "OTRA", grupo: 21, agregar: [(23, 1)]), _base.Db().LeerCatalogo(), (_, _) => []));
        Assert.Equal("La tarjeta ya existe en N3000 (G PRUEBA).", ex.Message);
    }

    [Fact]
    public async Task Nueva_reintentada_tras_fallar_la_subida_no_duplica_la_persona()
    {
        var wg = new ControladorasFalsas();
        wg.SinRespuesta.Add(SnTecnologia);
        var cambio = Cambio(TiposCambio.Nueva, 7711598, nombre: "YIRAIDA FERMIN", grupo: 21, agregar: [(23, 1)]);

        var primero = await Aplicador(wg).AplicarAsync(cambio);
        Assert.Equal(EstadoAplicacion.Error, primero.Estado);
        Assert.StartsWith("Guardado en N3000; no se pudo subir a Tecnologia (192.0.2.215)", primero.Error);
        Assert.DoesNotContain(wg.Llamadas, l => l.StartsWith("50"));

        wg.SinRespuesta.Clear();
        var segundo = await Aplicador(wg).AplicarAsync(cambio);
        Assert.Equal(EstadoAplicacion.Aplicado, segundo.Estado);
        Assert.Equal(1, _base.ContarFilas("t_b_Consumer", "WHERE f_CardNO = 7711598"));
        Assert.Equal(new byte[] { 1, 0, 0, 0 }, Assert.Single(wg.Agregados).Permiso.Puertas);
        Assert.Contains("nueva (reintento)", Bitacora()[1]);

        // A different change with the same card is still refused.
        var otro = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Nueva, 7711598, nombre: "X", grupo: 21, agregar: [(23, 1)], id: "otro-id"));
        Assert.Equal("La tarjeta ya existe en N3000 (YIRAIDA FERMIN).", otro.Error);
    }

    // -------------------------------------------------------------- puertas

    [Fact]
    public async Task Puertas_agrega_exacto_y_quita_los_permisos_residenciales_de_esa_persona()
    {
        var wg = new ControladorasFalsas();
        wg.Actual[SnTecnologia] = new PermisoTarjeta(7700001, new DateOnly(2024, 1, 15), new DateOnly(2099, 12, 31), [1, 0, 0, 0], 345678);
        var otrasAntes = _base.Privilegios(102);

        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(24, 2)]));

        Assert.Equal(EstadoAplicacion.Aplicado, r.Estado);
        Assert.Equal([(23, 1), (24, 2)], _base.Privilegios(100)); // residential doors 1 and 7 are gone
        Assert.Equal(otrasAntes, _base.Privilegios(102));         // nobody else is touched
        Assert.Equal([(13, 1), (14, 2)], _base.Privilegios(103));
        Assert.Equal(new byte[] { 1, 2, 0, 0 }, Assert.Single(wg.Agregados).Permiso.Puertas);
        Assert.Equal(new DateOnly(2024, 1, 15), wg.Agregados[0].Permiso.Desde);
        Assert.DoesNotContain(wg.Llamadas, l => l.EndsWith("223181684") || l.EndsWith("423132691")); // never residential controllers
        Assert.Equal("Agente Portal: puertas tarjeta 7700001 por Ana Pérez: +[RRHH] -[]; quitados 2 permisos en controladoras no gestionadas; " +
                     "Tecnologia/RRHH: antes [1,0,0,0] después [1,2,0,0]; cambio 6f1c2d1e-0000-4000-8000-000000000001", Bitacora().Single());
    }

    [Fact]
    public async Task Puertas_quita_solo_lo_pedido_y_no_toca_otras_controladoras()
    {
        var wg = new ControladorasFalsas();
        wg.Actual[SnTecnologia] = new PermisoTarjeta(7700005, new DateOnly(2024, 1, 15), new DateOnly(2099, 12, 31), [1, 1, 0, 0], 345678);
        wg.Actual[SnPresidencia] = new PermisoTarjeta(7700005, new DateOnly(2024, 1, 15), new DateOnly(2099, 12, 31), [1, 0, 0, 0], 345678);

        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700005, persona: 104, quitar: [24]));

        Assert.Equal(EstadoAplicacion.Aplicado, r.Estado);
        Assert.Equal([(11, 1), (23, 1)], _base.Privilegios(104));
        Assert.Equal([$"5A {SnTecnologia}", $"50 {SnTecnologia}"], wg.Llamadas); // Presidencia (controller 5) untouched
        Assert.Equal(new byte[] { 1, 0, 0, 0 }, wg.Agregados.Single().Permiso.Puertas);
        Assert.Empty(wg.Borrados);
    }

    [Fact]
    public async Task Puerta_de_la_controladora_que_N3000_no_tiene_se_conserva_al_subir()
    {
        var wg = new ControladorasFalsas();
        // The controller also grants RRHH to Ana; N3000 does not list it and the change does not remove it.
        wg.Actual[SnTecnologia] = new PermisoTarjeta(7700001, new DateOnly(2024, 1, 15), new DateOnly(2099, 12, 31), [1, 1, 0, 0], 345678);
        await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(23, 2)]));
        Assert.Equal(new byte[] { 2, 1, 0, 0 }, wg.Agregados.Single().Permiso.Puertas);
        Assert.Equal([(23, 2)], _base.Privilegios(100));
    }

    [Fact]
    public async Task Sin_respuesta_a_la_consulta_no_se_envia_el_permiso_pero_N3000_queda_guardado()
    {
        var wg = new ControladorasFalsas();
        wg.SinRespuesta.Add(SnTecnologia);
        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(24, 1)]));

        Assert.Equal(EstadoAplicacion.Error, r.Estado);
        Assert.Equal("Guardado en N3000; no se pudo subir a RRHH (192.0.2.215). Tecnologia/RRHH: sin respuesta, no se subió", r.Error);
        Assert.Equal([$"5A {SnTecnologia}"], wg.Llamadas);
        Assert.Equal([(23, 1), (24, 1)], _base.Privilegios(100));
        Assert.Contains("Tecnologia/RRHH: sin respuesta, no se subió", Bitacora().Single());
        var paraPortal = r.ParaPortal("x")!;
        Assert.False(paraPortal.Ok);
        Assert.Null(paraPortal.Persona);
    }

    [Fact]
    public async Task Falla_al_escribir_en_la_controladora_se_reporta()
    {
        var wg = new ControladorasFalsas();
        wg.FallaAlEscribir.Add(SnTecnologia);
        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(24, 1)]));
        Assert.Equal(EstadoAplicacion.Error, r.Estado);
        Assert.StartsWith("Guardado en N3000; no se pudo subir a RRHH (192.0.2.215)", r.Error);
    }

    [Fact]
    public async Task Rechaza_puertas_no_gestionadas_sin_tocar_nada()
    {
        var wg = new ControladorasFalsas();
        var antes = _base.Privilegios(100);
        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(1, 1)]));
        Assert.Equal(EstadoAplicacion.Error, r.Estado);
        Assert.Contains("no pertenece a las controladoras gestionadas", r.Error);
        Assert.Equal(antes, _base.Privilegios(100));
        Assert.Empty(wg.Llamadas);
        Assert.Empty(Bitacora());
        Assert.False(Directory.Exists(Path.Combine(_base.Carpeta, "BACKUP")));

        var r2 = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Retirar, 7700001, persona: 100, quitar: [7]));
        Assert.Equal(EstadoAplicacion.Error, r2.Estado);
        Assert.Equal(antes, _base.Privilegios(100));
    }

    [Fact]
    public async Task Rechaza_tarjeta_que_no_coincide_con_la_persona()
    {
        var wg = new ControladorasFalsas();
        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 9999999, persona: 100, agregar: [(24, 1)]));
        Assert.Equal(EstadoAplicacion.Error, r.Estado);
        Assert.Contains("no coincide", r.Error);
        Assert.Equal([(1, 1), (7, 1), (23, 1)], _base.Privilegios(100));
        Assert.Empty(wg.Agregados);
    }

    // -------------------------------------------------------------- retirar

    [Fact]
    public async Task Retirar_borra_exacto_y_la_persona_se_queda()
    {
        var wg = new ControladorasFalsas();
        wg.Actual[SnTecnologia] = new PermisoTarjeta(7700005, new DateOnly(2024, 1, 15), new DateOnly(2099, 12, 31), [1, 1, 0, 0], 345678);
        wg.Actual[SnPresidencia] = new PermisoTarjeta(7700005, new DateOnly(2024, 1, 15), new DateOnly(2099, 12, 31), [1, 0, 0, 0], 345678);

        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Retirar, 7700005, persona: 104, quitar: [23, 24, 11]));

        Assert.Equal(EstadoAplicacion.Aplicado, r.Estado);
        Assert.Empty(_base.Privilegios(104));
        Assert.Equal(1, _base.ContarFilas("t_b_Consumer", "WHERE f_ConsumerID = 104"));
        Assert.Empty(wg.Agregados);
        Assert.Equal([(SnPresidencia, 7700005u), (SnTecnologia, 7700005u)], wg.Borrados.OrderBy(b => b.Sn));
        Assert.Empty(r.Persona!.Permisos);
    }

    [Fact]
    public async Task Retirar_no_borra_la_tarjeta_si_la_controladora_tiene_otra_puerta()
    {
        var wg = new ControladorasFalsas();
        wg.Actual[SnTecnologia] = new PermisoTarjeta(7700005, new DateOnly(2024, 1, 15), new DateOnly(2099, 12, 31), [1, 1, 4, 0], 345678);
        await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Retirar, 7700005, persona: 104, quitar: [23, 24]));
        Assert.Empty(wg.Borrados);
        Assert.Equal(new byte[] { 0, 0, 4, 0 }, wg.Agregados.Single().Permiso.Puertas);
        Assert.Equal([(11, 1)], _base.Privilegios(104));
    }

    // ------------------------------------------------------ writes disabled

    [Fact]
    public async Task Con_escritura_deshabilitada_no_aplica_nada()
    {
        var wg = new ControladorasFalsas();
        var r = await Aplicador(wg, escritura: false).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(24, 1)]));
        Assert.Equal(EstadoAplicacion.Pendiente, r.Estado);
        Assert.Equal("Escritura deshabilitada", r.Detalle);
        Assert.Null(r.ParaPortal("x"));
        Assert.Equal([(1, 1), (7, 1), (23, 1)], _base.Privilegios(100));
        Assert.Empty(wg.Llamadas);
        Assert.False(Directory.Exists(Path.Combine(_base.Carpeta, "BACKUP")));
    }

    [Fact]
    public async Task Base_bloqueada_deja_el_cambio_pendiente()
    {
        var wg = new ControladorasFalsas();
        using var exclusiva = new OleDbConnection(
            $"Provider=Microsoft.Jet.OLEDB.4.0;Data Source={_base.Mdb};Mode=Share Exclusive;OLE DB Services=-4;Jet OLEDB:Database Password={BaseDePrueba.Password};");
        exclusiva.Open();

        var r = await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(24, 1)]));

        Assert.Equal(EstadoAplicacion.Pendiente, r.Estado);
        Assert.Null(r.ParaPortal("x"));
        Assert.Empty(wg.Agregados);
        exclusiva.Close();
        Assert.Equal([(1, 1), (7, 1), (23, 1)], _base.Privilegios(100));
    }

    // --------------------------------------------------------------- backup

    [Fact]
    public async Task Respalda_antes_de_la_primera_escritura_del_dia()
    {
        var wg = new ControladorasFalsas();
        await Aplicador(wg).AplicarAsync(Cambio(TiposCambio.Puertas, 7700001, persona: 100, agregar: [(24, 1)]));
        var respaldo = Path.Combine(_base.Carpeta, "BACKUP", "agente-20261202.mdb");
        Assert.True(File.Exists(respaldo));
        // The copy is the state before the write: Ana still holds her residential doors and not RRHH.
        using (var cn = new OleDbConnection(N3000Db.CadenaConexion(respaldo, BaseDePrueba.Password, soloLectura: true)))
        {
            cn.Open();
            using var cmd = new OleDbCommand("SELECT f_DoorID FROM t_d_Privilege WHERE f_ConsumerID = 100 ORDER BY f_DoorID", cn);
            using var r = cmd.ExecuteReader();
            var puertas = new List<int>();
            while (r.Read()) puertas.Add(r.GetInt32(0));
            Assert.Equal([1, 7, 23], puertas);
        }
        Assert.Equal([(23, 1), (24, 1)], _base.Privilegios(100));
        Assert.Null(_base.Db(Ahora).RespaldarSiHaceFalta()); // already done today
    }

    [Fact]
    public void Conserva_solo_los_ultimos_tres_respaldos_del_agente()
    {
        var carpeta = Path.Combine(_base.Carpeta, "BACKUP");
        Directory.CreateDirectory(carpeta);
        foreach (var dia in new[] { "20261128", "20261129", "20261130", "20261201" })
            File.WriteAllText(Path.Combine(carpeta, $"agente-{dia}.mdb"), "x");
        File.WriteAllText(Path.Combine(carpeta, "iCCard3000_N3000.mdb"), "de N3000");
        File.WriteAllText(Path.Combine(carpeta, "agente-notas.mdb"), "otro");

        var creado = _base.Db(Ahora).RespaldarSiHaceFalta();

        Assert.Equal(Path.Combine(carpeta, "agente-20261202.mdb"), creado);
        Assert.Equal(["agente-20261130.mdb", "agente-20261201.mdb", "agente-20261202.mdb", "agente-notas.mdb", "iCCard3000_N3000.mdb"],
            Directory.GetFiles(carpeta).Select(Path.GetFileName).Order());
    }

    [Fact]
    public void Siguiente_consumer_no()
    {
        Assert.Equal("5000500050011152", N3000Db.SiguienteConsumerNo(["5000500050011151", "123", "50005000500119999", "5000500050011150", "abcdabcdabcdabcd"]));
        Assert.Equal("0000000000000010", N3000Db.SiguienteConsumerNo(["0000000000000009"]));
    }
}

/// <summary>Read-only checks against the development COPY of iCCard3000.mdb (skipped when absent).</summary>
public class CopiaDeDesarrolloTests(ITestOutputHelper salida)
{
    [Fact]
    public void Snapshot_de_la_copia_de_desarrollo_solo_lectura()
    {
        var env = Path.Combine(Rutas.CarpetaAgente(), ".env");
        if (!File.Exists(env))
        {
            salida.WriteLine("Sin access-agent/.env: prueba omitida.");
            return;
        }
        var cfg = Config.Desde(Config.LeerEnv(File.ReadAllText(env)), requierePortal: false);
        if (!File.Exists(cfg.MdbPath))
        {
            salida.WriteLine("No existe la copia de N3K_MDB: prueba omitida.");
            return;
        }
        var escrituraAntes = File.GetLastWriteTimeUtc(cfg.MdbPath);
        var s = new N3000Db(cfg.MdbPath, cfg.DbPassword, cfg.ControladorasSn).LeerSnapshot("prueba");
        salida.WriteLine($"controladoras={s.Controladoras.Count} puertas={s.Puertas.Count} franjas={s.Franjas.Count} grupos={s.Grupos.Count} " +
                         $"personas={s.Personas.Count} permisos={s.Personas.Sum(p => p.Permisos.Count)}");
        Assert.Equal(cfg.ControladorasSn.Count, s.Controladoras.Count);
        Assert.Equal(2 * s.Controladoras.Count, s.Puertas.Count);
        Assert.Contains(s.Franjas, f => f.N3kId == 1 && f.Nombre == "Cualquier hora");
        Assert.NotEmpty(s.Personas);
        Assert.All(s.Personas.SelectMany(p => p.Permisos), p => Assert.Contains(s.Puertas, x => x.N3kId == p.PuertaId));
        Assert.Equal(escrituraAntes, File.GetLastWriteTimeUtc(cfg.MdbPath));
    }
}
