namespace AccessAgent.Tests;

public static class Rutas
{
    /// <summary>The access-agent folder (walks up from the test binaries).</summary>
    public static string CarpetaAgente()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "AccessAgent.csproj"))) dir = dir.Parent;
        return dir?.FullName ?? throw new DirectoryNotFoundException("No se encontró access-agent/AccessAgent.csproj");
    }
}

public class ConfigTests
{
    private const string Completo = """
        # comentario
        PORTAL_URL=https://ejemplo.test/
        ACCESS_AGENT_SECRET="secreto"
        N3K_MDB=C:\N3000\iCCard3000.mdb
        N3K_DB_PASSWORD='clave'
        CONTROLADORAS_SN=223181630, 223181853;223303476 225011114,223206462

        """;

    [Fact]
    public void Lee_todas_las_claves_quita_comillas_y_la_barra_final()
    {
        var cfg = Config.Desde(Config.LeerEnv(Completo));
        Assert.Equal("https://ejemplo.test", cfg.PortalUrl);
        Assert.Equal("secreto", cfg.Secret);
        Assert.Equal(@"C:\N3000\iCCard3000.mdb", cfg.MdbPath);
        Assert.Equal("clave", cfg.DbPassword);
        Assert.Equal(new uint[] { 223181630, 223181853, 223303476, 225011114, 223206462 }, cfg.ControladorasSn);
    }

    [Fact]
    public void Escritura_deshabilitada_por_defecto()
    {
        Assert.False(Config.Desde(Config.LeerEnv(Completo)).EscrituraHabilitada);
        Assert.False(Config.Desde(Config.LeerEnv(Completo + "ESCRITURA_HABILITADA=no\n")).EscrituraHabilitada);
        Assert.False(Config.Desde(Config.LeerEnv(Completo + "ESCRITURA_HABILITADA=\n")).EscrituraHabilitada);
        Assert.True(Config.Desde(Config.LeerEnv(Completo + "ESCRITURA_HABILITADA=true\n")).EscrituraHabilitada);
        Assert.True(Config.Desde(Config.LeerEnv(Completo + "ESCRITURA_HABILITADA=1\n")).EscrituraHabilitada);
    }

    [Theory]
    [InlineData("PORTAL_URL")]
    [InlineData("ACCESS_AGENT_SECRET")]
    [InlineData("N3K_MDB")]
    [InlineData("N3K_DB_PASSWORD")]
    [InlineData("CONTROLADORAS_SN")]
    public void Falta_una_clave_obligatoria(string clave)
    {
        var valores = Config.LeerEnv(Completo);
        valores.Remove(clave);
        var ex = Assert.Throws<ConfigException>(() => Config.Desde(valores));
        Assert.Contains(clave, ex.Message);
    }

    [Fact]
    public void La_prueba_no_necesita_el_portal()
    {
        var valores = Config.LeerEnv(Completo);
        valores.Remove("PORTAL_URL");
        valores.Remove("ACCESS_AGENT_SECRET");
        var cfg = Config.Desde(valores, requierePortal: false);
        Assert.Equal(5, cfg.ControladorasSn.Count);
    }

    [Theory]
    [InlineData("abc")]
    [InlineData("0")]
    [InlineData("-5")]
    [InlineData(" , ")]
    public void Seriales_invalidos(string texto) => Assert.Throws<ConfigException>(() => Config.LeerSeriales(texto));

    [Fact]
    public void Carga_el_env_de_una_carpeta()
    {
        var carpeta = Path.Combine(Path.GetTempPath(), "access-agent-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(carpeta);
        try
        {
            File.WriteAllText(Path.Combine(carpeta, ".env"), "\uFEFF" + Completo.Replace("\n", "\r\n"));
            var cfg = Config.Cargar(carpeta);
            Assert.Equal("secreto", cfg.Secret);
            Assert.Equal(5, cfg.ControladorasSn.Count);
        }
        finally
        {
            Directory.Delete(carpeta, true);
        }
    }

    [Fact]
    public void El_env_example_no_trae_valores_reales_y_tiene_todas_las_claves()
    {
        var ejemplo = File.ReadAllText(Path.Combine(Rutas.CarpetaAgente(), ".env.example"));
        var valores = Config.LeerEnv(ejemplo);
        foreach (var clave in new[] { "PORTAL_URL", "ACCESS_AGENT_SECRET", "N3K_MDB", "N3K_DB_PASSWORD", "CONTROLADORAS_SN", "ESCRITURA_HABILITADA" })
            Assert.True(valores.ContainsKey(clave), clave);
        Assert.False(Config.EsVerdadero(valores["ESCRITURA_HABILITADA"]));

        // The real password must never be in the example file.
        var real = Path.Combine(Rutas.CarpetaAgente(), ".env");
        if (File.Exists(real))
        {
            var clave = Config.LeerEnv(File.ReadAllText(real)).GetValueOrDefault("N3K_DB_PASSWORD");
            if (!string.IsNullOrEmpty(clave)) Assert.DoesNotContain(clave, ejemplo);
        }
    }
}
