namespace AccessAgent.Tests;

public class PlanificadorTests
{
    // Managed controllers as in N3000 (ids 5, 6, 9, 10, 17).
    private static readonly Catalogo Cat = new()
    {
        Controladoras =
        [
            new Controladora(5, 5, 223181853, "192.0.2.212", 60000, "SBC"),
            new Controladora(6, 4, 223181630, "192.0.2.211", 60000, "SBC"),
            new Controladora(9, 7, 223303476, "192.0.2.214", 60000, "ASI"),
            new Controladora(10, 8, 225011114, "192.0.2.215", 60000, "SBC"),
            new Controladora(17, 13, 223206462, "192.0.2.220", 60000, "PMO"),
        ],
        Puertas =
        [
            new Puerta(11, 5, 1, "Presidencia - Parqueo", true),
            new Puerta(12, 5, 2, "Contabilidad", true),
            new Puerta(13, 6, 1, "AdmPrincipal", true),
            new Puerta(14, 6, 2, "AdmPasillo", true),
            new Puerta(21, 9, 1, "COMEDOR-Contenedor", true),
            new Puerta(22, 9, 2, "ASI", true),
            new Puerta(23, 10, 1, "Tecnologia", true),
            new Puerta(24, 10, 2, "RRHH", true),
            new Puerta(47, 17, 1, "PMO-Contenedor", true),
            new Puerta(48, 17, 2, "m013-2", false),
        ],
        Franjas = new Dictionary<int, string> { [1] = "Cualquier hora", [2] = "Franja 2" },
        Grupos = new Dictionary<int, string> { [21] = "COLABORADORES - TECNOLOGIA" },
    };

    private const uint Tarjeta = 7711598;
    private static readonly DateOnly Hoy = new(2026, 12, 2);
    private static readonly DateOnly Fin = new(2099, 12, 31);

    private static CambioPortal Cambio(string tipo, IEnumerable<(int, int)>? agregar = null, IEnumerable<int>? quitar = null) => new()
    {
        Id = "c1",
        Tipo = tipo,
        CreadoPor = "Prueba",
        Datos = new DatosCambio
        {
            Tarjeta = Tarjeta,
            PersonaId = tipo == TiposCambio.Nueva ? null : 11218,
            Nombre = tipo == TiposCambio.Nueva ? "NUEVA PERSONA" : null,
            GrupoId = tipo == TiposCambio.Nueva ? 21 : null,
            Agregar = [.. (agregar ?? []).Select(a => new PermisoPuerta(a.Item1, a.Item2))],
            Quitar = [.. quitar ?? []],
        },
    };

    private static PermisoTarjeta EnControladora(params byte[] puertas) => new(Tarjeta, new DateOnly(2025, 1, 10), Fin, puertas, 345678);

    private static IReadOnlyList<PlanControladora> Plan(CambioPortal c, IEnumerable<(int, int)> despues, Dictionary<int, EstadoControladora> estados) =>
        Planificador.Planificar(c.Datos, Cat, Tarjeta, Hoy, Fin, 345678, [.. despues.Select(d => new PermisoGestionado(d.Item1, d.Item2))], estados);

    private static Dictionary<int, EstadoControladora> Responden(params (int Id, PermisoTarjeta? Actual)[] e) =>
        e.ToDictionary(x => x.Id, x => new EstadoControladora(true, x.Actual));

    [Fact]
    public void Agregar_una_puerta_combina_con_las_demas_de_esa_controladora()
    {
        var c = Cambio(TiposCambio.Puertas, agregar: [(24, 1)]);
        var plan = Plan(c, despues: [(23, 1), (24, 1)], Responden((10, EnControladora(1, 0, 0, 0))));
        var p = Assert.Single(plan);
        Assert.Equal(TipoAccion.Agregar, p.Accion);
        Assert.Equal(10, p.Controladora.N3kId);
        Assert.Equal(new byte[] { 1, 1, 0, 0 }, p.Permiso!.Puertas);
        Assert.Equal(new byte[] { 1, 0, 0, 0 }, p.Antes);
    }

    [Fact]
    public void Puerta_que_tiene_la_controladora_y_no_esta_en_N3000_ni_en_quitar_se_conserva()
    {
        // The controller grants RRHH (and an unknown door 3) that N3000 does not list: never dropped.
        var c = Cambio(TiposCambio.Puertas, agregar: [(23, 2)]);
        var plan = Plan(c, despues: [(23, 2)], Responden((10, EnControladora(1, 1, 3, 0))));
        Assert.Equal(new byte[] { 2, 1, 3, 0 }, Assert.Single(plan).Permiso!.Puertas);
    }

    [Fact]
    public void Puerta_en_quitar_queda_en_cero_aunque_la_controladora_la_tenga()
    {
        var c = Cambio(TiposCambio.Puertas, quitar: [24]);
        var plan = Plan(c, despues: [(23, 1)], Responden((10, EnControladora(1, 1, 0, 0))));
        var p = Assert.Single(plan);
        Assert.Equal(TipoAccion.Agregar, p.Accion);
        Assert.Equal(new byte[] { 1, 0, 0, 0 }, p.Permiso!.Puertas);
    }

    [Fact]
    public void Borrar_solo_si_el_cambio_quito_puertas_ahi_y_no_queda_ninguna()
    {
        var c = Cambio(TiposCambio.Retirar, quitar: [23, 24]);
        var plan = Plan(c, despues: [], Responden((10, EnControladora(1, 1, 0, 0))));
        var p = Assert.Single(plan);
        Assert.Equal(TipoAccion.Borrar, p.Accion);
        Assert.Equal(new byte[] { 0, 0, 0, 0 }, p.Despues);
    }

    [Fact]
    public void No_borra_si_la_controladora_tiene_otra_puerta_no_pedida()
    {
        var c = Cambio(TiposCambio.Retirar, quitar: [23, 24]);
        var plan = Plan(c, despues: [], Responden((10, EnControladora(1, 1, 5, 0))));
        var p = Assert.Single(plan);
        Assert.Equal(TipoAccion.Agregar, p.Accion);
        Assert.Equal(new byte[] { 0, 0, 5, 0 }, p.Permiso!.Puertas);
    }

    [Fact]
    public void No_borra_si_la_tarjeta_no_esta_en_la_controladora()
    {
        var c = Cambio(TiposCambio.Retirar, quitar: [23]);
        var plan = Plan(c, despues: [], Responden((10, null)));
        Assert.Equal(TipoAccion.Ninguna, Assert.Single(plan).Accion);
    }

    [Fact]
    public void Quitar_en_una_controladora_no_toca_las_demas()
    {
        // The person holds doors on controllers 5 and 6 too; the change only touches 10.
        var c = Cambio(TiposCambio.Puertas, quitar: [24]);
        var plan = Plan(c, despues: [(23, 1), (11, 1), (13, 1)], Responden((10, EnControladora(1, 1, 0, 0))));
        var p = Assert.Single(plan);
        Assert.Equal(10, p.Controladora.N3kId);
        Assert.DoesNotContain(plan, x => x.Accion == TipoAccion.Borrar);
    }

    [Fact]
    public void Sin_respuesta_a_la_consulta_no_se_escribe_esa_controladora()
    {
        var c = Cambio(TiposCambio.Puertas, agregar: [(23, 1), (11, 1)]);
        var estados = Responden((5, null));
        estados[10] = EstadoControladora.SinRespuesta;
        var plan = Plan(c, despues: [(23, 1), (11, 1)], estados);
        Assert.Equal(TipoAccion.Agregar, plan.Single(p => p.Controladora.N3kId == 5).Accion);
        Assert.Equal(TipoAccion.SinRespuesta, plan.Single(p => p.Controladora.N3kId == 10).Accion);
        Assert.Null(plan.Single(p => p.Controladora.N3kId == 10).Permiso);
    }

    [Fact]
    public void Controladora_sin_lectura_previa_se_trata_como_sin_respuesta()
    {
        var c = Cambio(TiposCambio.Puertas, agregar: [(23, 1)]);
        var plan = Plan(c, despues: [(23, 1)], []);
        Assert.Equal(TipoAccion.SinRespuesta, Assert.Single(plan).Accion);
    }

    [Fact]
    public void Conserva_la_fecha_de_inicio_mas_temprana_de_la_controladora_y_usa_el_fin_de_N3000()
    {
        var c = Cambio(TiposCambio.Puertas, agregar: [(24, 1)]);
        var actual = new PermisoTarjeta(Tarjeta, new DateOnly(2023, 5, 1), new DateOnly(2030, 1, 1), [1, 0, 0, 0], 345678);
        var p = Assert.Single(Plan(c, despues: [(23, 1), (24, 1)], Responden((10, actual)))).Permiso!;
        Assert.Equal(new DateOnly(2023, 5, 1), p.Desde);
        Assert.Equal(Fin, p.Hasta);

        var posterior = actual with { Desde = new DateOnly(2027, 1, 1) };
        Assert.Equal(Hoy, Assert.Single(Plan(c, despues: [(23, 1), (24, 1)], Responden((10, posterior)))).Permiso!.Desde);

        var basura = actual with { Desde = DateOnly.MinValue };
        Assert.Equal(Hoy, Assert.Single(Plan(c, despues: [(23, 1), (24, 1)], Responden((10, basura)))).Permiso!.Desde);
    }

    [Fact]
    public void Nunca_quita_lo_que_no_se_pidio_en_ningun_escenario()
    {
        // Exhaustive over the two Tecnologia/RRHH doors: before state (DB and controller), agregar, quitar.
        int[] puertas = [23, 24];
        var rnd = new Random(1234);
        for (var i = 0; i < 2000; i++)
        {
            var antesDb = puertas.Where(_ => rnd.Next(2) == 0).ToHashSet();
            var enControladora = new byte[4];
            for (var k = 0; k < 4; k++) enControladora[k] = (byte)(rnd.Next(3) == 0 ? rnd.Next(1, 3) : 0);
            var agregar = puertas.Where(_ => rnd.Next(3) == 0).ToList();
            var quitar = puertas.Where(p => !agregar.Contains(p) && rnd.Next(3) == 0).ToList();
            if (agregar.Count + quitar.Count == 0) continue;

            var despues = antesDb.Union(agregar).Except(quitar).Select(p => (p, 1)).ToList();
            var c = Cambio(TiposCambio.Puertas, agregar: agregar.Select(a => (a, 1)), quitar: quitar);
            var actual = enControladora.Any(b => b > 0) ? EnControladora(enControladora) : null;
            var plan = Plan(c, despues, Responden((10, actual)));
            var p = Assert.Single(plan);

            for (var k = 0; k < 4; k++)
            {
                var puerta = Cat.PuertasDe(10).FirstOrDefault(x => x.Numero == k + 1);
                var pedidoQuitar = puerta is not null && quitar.Contains(puerta.N3kId);
                var loTeniaAlguien = enControladora[k] > 0 || (puerta is not null && antesDb.Contains(puerta.N3kId));
                if (!pedidoQuitar && loTeniaAlguien)
                {
                    Assert.Equal(TipoAccion.Agregar, p.Accion);
                    Assert.True(p.Permiso!.Puertas[k] > 0, $"escenario {i}: se perdió la puerta {k + 1}");
                }
                if (pedidoQuitar) Assert.Equal(0, p.Despues[k]);
            }
            if (p.Accion == TipoAccion.Borrar) Assert.NotEmpty(quitar);
        }
    }

    [Theory]
    [InlineData(1)]   // residential door
    [InlineData(7)]
    [InlineData(999)]
    public void Rechaza_puertas_no_gestionadas_en_agregar_y_en_quitar(int puerta)
    {
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio(TiposCambio.Puertas, agregar: [(puerta, 1)]), Cat));
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio(TiposCambio.Puertas, quitar: [puerta]), Cat));
        Assert.Throws<CambioRechazadoException>(() => Planificador.ControladorasTocadas(Cambio(TiposCambio.Puertas, quitar: [puerta]).Datos, Cat));
    }

    [Fact]
    public void Rechaza_cambios_incoherentes()
    {
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio(TiposCambio.Puertas, agregar: [(23, 1)], quitar: [23]), Cat));
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio(TiposCambio.Puertas, agregar: [(23, 1), (23, 2)]), Cat));
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio(TiposCambio.Puertas, agregar: [(23, 9)]), Cat));
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio(TiposCambio.Retirar, agregar: [(23, 1)]), Cat));
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio(TiposCambio.Nueva, agregar: [(23, 1)], quitar: [24]), Cat));
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(Cambio("borrar_todo"), Cat));
        var sinTarjeta = Cambio(TiposCambio.Puertas, agregar: [(23, 1)]);
        sinTarjeta.Datos.Tarjeta = 0;
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(sinTarjeta, Cat));
        var grande = Cambio(TiposCambio.Puertas, agregar: [(23, 1)]);
        grande.Datos.Tarjeta = (long)uint.MaxValue + 1;
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(grande, Cat));
        var sinGrupo = Cambio(TiposCambio.Nueva, agregar: [(23, 1)]);
        sinGrupo.Datos.GrupoId = 777;
        Assert.Throws<CambioRechazadoException>(() => Planificador.Validar(sinGrupo, Cat));
    }

    [Fact]
    public void Describe_antes_y_despues_por_controladora()
    {
        var c = Cambio(TiposCambio.Puertas, quitar: [24]);
        var p = Assert.Single(Plan(c, despues: [(23, 1)], Responden((10, EnControladora(1, 1, 0, 0)))));
        Assert.Equal("Tecnologia/RRHH: antes [1,1,0,0] después [1,0,0,0]", Planificador.Describir(p, Cat));
    }
}
