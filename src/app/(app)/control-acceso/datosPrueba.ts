import type { DatosControlAcceso, PersonaAcceso } from "@/lib/controlAcceso/vista";

// Shared sample data for the Control de acceso component tests.

export function personaPrueba(over: Partial<PersonaAcceso> = {}): PersonaAcceso {
  return {
    id: 100,
    consumerNo: "5000500050011151",
    nombre: "ANA DIAZ",
    tarjeta: 7711598,
    grupoId: 21,
    grupo: "COLABORADORES - TECNOLOGIA",
    vigenteDesde: "2026-01-02",
    vigenteHasta: "2099-12-31",
    contacto: { id: "c-ana", nombre: "Ana Díaz", departamento: "Tecnología", activo: true, foto: null },
    vinculo: "auto",
    permisos: [
      { puerta_id: 23, franja_id: 1 },
      { puerta_id: 24, franja_id: 1 },
    ],
    cambioPendiente: null,
    ultimoError: null,
    ...over,
  };
}

export function datosPrueba(over: Partial<DatosControlAcceso> = {}): DatosControlAcceso {
  return {
    permisos: { ver: true, agregar: true, editar: true },
    personas: [
      personaPrueba(),
      personaPrueba({ id: 101, nombre: "PEDRO GOMEZ", tarjeta: 5512345, contacto: { id: "c-pedro", nombre: "Pedro Gómez", departamento: null, activo: false, foto: null }, vinculo: "manual", permisos: [{ puerta_id: 23, franja_id: 1 }] }),
      personaPrueba({ id: 102, nombre: "CONTRATISTA LIMPIEZA", tarjeta: 9001, contacto: null, vinculo: null, permisos: [] }),
    ],
    nuevas: [],
    controladoras: [
      {
        id: 10,
        numero: 8,
        sn: 225011114,
        ip: "192.168.30.215",
        zona: "OFICINAS CORPORATIVAS\\SBC",
        estado: "responde",
        ultimaRespuestaAt: "2026-12-02T15:00:00Z",
        puertas: [
          { id: 23, controladoraId: 10, numero: 1, nombre: "Tecnologia", habilitada: true, personas: 2 },
          { id: 24, controladoraId: 10, numero: 2, nombre: "RRHH", habilitada: true, personas: 1 },
        ],
      },
      {
        id: 5,
        numero: 5,
        sn: 223181853,
        ip: "192.168.30.212",
        zona: "OFICINAS CORPORATIVAS\\SBC",
        estado: "responde",
        ultimaRespuestaAt: "2026-12-02T15:00:00Z",
        puertas: [{ id: 11, controladoraId: 5, numero: 2, nombre: "Contabilidad", habilitada: true, personas: 0 }],
      },
    ],
    franjas: [
      { id: 1, nombre: "Cualquier hora" },
      { id: 2, nombre: "06:00 a 18:00" },
    ],
    grupos: [{ id: 21, nombre: "COLABORADORES - TECNOLOGIA" }],
    agente: { estado: "conectado", ultimaConexionAt: "2026-12-02T15:00:00Z", version: "1.0.0", ultimoSnapshotAt: "2026-12-02T14:58:00Z" },
    historial: [],
    contactos: [
      { id: "c-ana", nombre: "Ana Díaz", departamento: "Tecnología" },
      { id: "c-luis", nombre: "Luis Mora", departamento: "Contabilidad" },
    ],
    desactivados: [{ personaId: 101, nombre: "PEDRO GOMEZ", tarjeta: 5512345, contactoNombre: "Pedro Gómez", desactivadoAt: "2026-11-30T15:00:00Z", puertas: 1, pendiente: false }],
    ...over,
  };
}
