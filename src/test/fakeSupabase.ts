// A small in-memory stand-in for the Supabase admin client, for tests of
// code that runs several queries in a row (agent routes, server actions).
// It covers the query-builder calls those use: select / insert / update /
// upsert / delete with eq, neq, in, is, ilike, lt, lte, gt, gte, order, limit,
// range, maybeSingle, single and `.select()` after a write. Columns written
// "a->>b" read a JSON field as text, like PostgREST. Selected columns are
// ignored (whole rows come back). `rpc(fn, args)` is recorded in
// `operaciones` (op "rpc", tabla = the function) and answered by the handler
// given with `alLlamar` (it can read and change `db`), else `{ data: null }`.

type Row = Record<string, unknown>;
type Op = "select" | "insert" | "update" | "upsert" | "delete" | "rpc";
type Resultado = { data: unknown; error: { message: string } | null; count: number | null };

export interface TablaFake {
  /** Primary key columns (for upsert without onConflict). */
  pk?: string[];
  /** Column defaults applied on insert / upsert of a new row. */
  defaults?: () => Row;
}

export interface Operacion {
  tabla: string;
  op: Op;
  valores?: unknown;
}

function leer(row: Row, col: string): unknown {
  const [base, campo] = col.split("->>");
  const v = row[base];
  if (campo === undefined) return v;
  if (v === null || typeof v !== "object") return null;
  const f = (v as Row)[campo];
  return f === null || f === undefined ? null : String(f);
}

export function crearFakeSupabase(inicial: Record<string, Row[]> = {}, tablas: Record<string, TablaFake> = {}) {
  const db: Record<string, Row[]> = {};
  for (const [t, filas] of Object.entries(inicial)) db[t] = filas.map((f) => ({ ...f }));
  const operaciones: Operacion[] = [];
  const fallos = new Map<string, string>();
  const funciones = new Map<string, (args: Row, db: Record<string, Row[]>) => unknown>();
  const tabla = (t: string) => (db[t] ??= []);

  class Query implements PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }> {
    private op: Op = "select";
    private valores: unknown;
    private opciones: { onConflict?: string; ignoreDuplicates?: boolean } = {};
    private filtros: ((r: Row) => boolean)[] = [];
    private orden: { col: string; asc: boolean }[] = [];
    private limite: number | null = null;
    private rango: [number, number] | null = null;
    private devolver = false;
    private uno: "single" | "maybe" | null = null;
    private contar = false;
    private soloCabecera = false;

    constructor(private readonly t: string) {}

    select(_cols?: string, opts?: { count?: string; head?: boolean }) {
      if (this.op === "select") {
        this.contar = Boolean(opts?.count);
        this.soloCabecera = Boolean(opts?.head);
      } else this.devolver = true;
      return this;
    }
    insert(v: unknown) {
      this.op = "insert";
      this.valores = v;
      return this;
    }
    update(v: unknown) {
      this.op = "update";
      this.valores = v;
      return this;
    }
    upsert(v: unknown, opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
      this.op = "upsert";
      this.valores = v;
      this.opciones = opts;
      return this;
    }
    delete() {
      this.op = "delete";
      return this;
    }
    eq(col: string, v: unknown) {
      this.filtros.push((r) => leer(r, col) === v);
      return this;
    }
    neq(col: string, v: unknown) {
      this.filtros.push((r) => leer(r, col) !== v);
      return this;
    }
    in(col: string, vs: unknown[]) {
      this.filtros.push((r) => vs.includes(leer(r, col)));
      return this;
    }
    is(col: string, v: unknown) {
      this.filtros.push((r) => (leer(r, col) ?? null) === v);
      return this;
    }
    /** Case-insensitive match; `%` is any text and `_` one character, like Postgres. */
    ilike(col: string, patron: string) {
      const cuerpo = patron
        .split("")
        .map((c) => (c === "%" ? ".*" : c === "_" ? "." : c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")))
        .join("");
      const re = new RegExp(`^${cuerpo}$`, "i");
      this.filtros.push((r) => {
        const v = leer(r, col);
        return typeof v === "string" && re.test(v);
      });
      return this;
    }
    /** Only `.not(col, "is", value)` is needed so far. */
    not(col: string, op: string, v: unknown) {
      if (op !== "is") throw new Error(`fakeSupabase: not(${op}) no soportado`);
      this.filtros.push((r) => (leer(r, col) ?? null) !== v);
      return this;
    }
    lt(col: string, v: string | number) {
      this.filtros.push((r) => (leer(r, col) as string | number) < v);
      return this;
    }
    lte(col: string, v: string | number) {
      this.filtros.push((r) => (leer(r, col) as string | number) <= v);
      return this;
    }
    gt(col: string, v: string | number) {
      this.filtros.push((r) => (leer(r, col) as string | number) > v);
      return this;
    }
    gte(col: string, v: string | number) {
      this.filtros.push((r) => (leer(r, col) as string | number) >= v);
      return this;
    }
    order(col: string, opts: { ascending?: boolean } = {}) {
      this.orden.push({ col, asc: opts.ascending !== false });
      return this;
    }
    limit(n: number) {
      this.limite = n;
      return this;
    }
    range(desde: number, hasta: number) {
      this.rango = [desde, hasta];
      return this;
    }
    single() {
      this.uno = "single";
      return this;
    }
    maybeSingle() {
      this.uno = "maybe";
      return this;
    }

    private coinciden(): Row[] {
      return tabla(this.t).filter((r) => this.filtros.every((f) => f(r)));
    }

    private ejecutar(): { data: unknown; error: { message: string } | null; count: number | null } {
      operaciones.push({ tabla: this.t, op: this.op, valores: this.valores });
      const fallo = fallos.get(`${this.t}:${this.op}`);
      if (fallo) return { data: null, error: { message: fallo }, count: null };
      const conf = tablas[this.t] ?? {};
      let filas: Row[] = [];
      if (this.op === "select") {
        filas = this.coinciden().map((r) => ({ ...r }));
        for (const o of [...this.orden].reverse()) {
          filas.sort((a, b) => {
            const x = leer(a, o.col) as string | number | null;
            const y = leer(b, o.col) as string | number | null;
            if (x === y) return 0;
            if (x === null || x === undefined) return 1;
            if (y === null || y === undefined) return -1;
            return (x < y ? -1 : 1) * (o.asc ? 1 : -1);
          });
        }
        const total = filas.length;
        if (this.rango) filas = filas.slice(this.rango[0], this.rango[1] + 1);
        if (this.limite !== null) filas = filas.slice(0, this.limite);
        if (this.soloCabecera) return { data: null, error: null, count: total };
        return this.resultado(filas, this.contar ? total : null);
      }
      if (this.op === "insert") {
        const nuevas = (Array.isArray(this.valores) ? this.valores : [this.valores]) as Row[];
        filas = nuevas.map((n) => ({ ...(conf.defaults?.() ?? {}), ...n }));
        tabla(this.t).push(...filas);
      } else if (this.op === "update") {
        filas = this.coinciden();
        for (const r of filas) Object.assign(r, this.valores as Row);
      } else if (this.op === "upsert") {
        const claves = this.opciones.onConflict?.split(",").map((c) => c.trim()) ?? conf.pk ?? ["id"];
        for (const n of (Array.isArray(this.valores) ? this.valores : [this.valores]) as Row[]) {
          const existente = tabla(this.t).find((r) => claves.every((c) => r[c] === n[c]));
          if (existente) {
            if (this.opciones.ignoreDuplicates) continue;
            Object.assign(existente, n);
            filas.push(existente);
          } else {
            const fila = { ...(conf.defaults?.() ?? {}), ...n };
            tabla(this.t).push(fila);
            filas.push(fila);
          }
        }
      } else {
        filas = this.coinciden();
        db[this.t] = tabla(this.t).filter((r) => !filas.includes(r));
      }
      if (!this.devolver) return { data: null, error: null, count: null };
      return this.resultado(filas.map((r) => ({ ...r })), null);
    }

    private resultado(filas: Row[], count: number | null) {
      if (this.uno === "single") return filas.length === 1 ? { data: filas[0], error: null, count } : { data: null, error: { message: "not one row" }, count };
      if (this.uno === "maybe") return { data: filas[0] ?? null, error: null, count };
      return { data: filas, error: null, count };
    }

    then<A = { data: unknown; error: { message: string } | null; count: number | null }, B = never>(
      ok?: ((v: { data: unknown; error: { message: string } | null; count: number | null }) => A | PromiseLike<A>) | null,
      mal?: ((e: unknown) => B | PromiseLike<B>) | null,
    ): PromiseLike<A | B> {
      return Promise.resolve().then(() => this.ejecutar()).then(ok, mal);
    }
  }

  return {
    db,
    operaciones,
    /** Makes every `op` on `tabla` fail with `mensaje` (op "rpc": the function named `t`). */
    fallar(t: string, op: Op, mensaje = "fallo simulado") {
      fallos.set(`${t}:${op}`, mensaje);
    },
    /** What `rpc(nombre, args)` answers: the handler's return value is `data`. */
    alLlamar(nombre: string, fn: (args: Row, db: Record<string, Row[]>) => unknown) {
      funciones.set(nombre, fn);
    },
    from: (t: string) => new Query(t),
    rpc(nombre: string, args: Row = {}): PromiseLike<Resultado> {
      return Promise.resolve().then((): Resultado => {
        operaciones.push({ tabla: nombre, op: "rpc", valores: args });
        const fallo = fallos.get(`${nombre}:rpc`);
        if (fallo) return { data: null, error: { message: fallo }, count: null };
        const fn = funciones.get(nombre);
        return { data: fn ? fn(args, db) : null, error: null, count: null };
      });
    },
  };
}

export type FakeSupabase = ReturnType<typeof crearFakeSupabase>;
