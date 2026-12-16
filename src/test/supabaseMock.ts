/** Minimal chainable stand-in for the database client, for page tests. */
export function makeSupabaseMock(tables: Record<string, unknown>, rpcs: Record<string, unknown> = {}, userId = "user-1") {
  const builder = (data: unknown) => {
    const b: any = {};
    ["select", "eq", "neq", "in", "is", "not", "or", "order", "gte", "lte", "gt", "lt", "limit", "range", "filter", "contains", "overlaps", "ilike"].forEach(
      (m) => { b[m] = () => b; }
    );
    const one = () => Promise.resolve({ data: Array.isArray(data) ? data[0] ?? null : data ?? null, error: null });
    b.single = one;
    b.maybeSingle = one;
    b.then = (res: any, rej: any) =>
      Promise.resolve({ data: data ?? [], error: null, count: Array.isArray(data) ? data.length : 0 }).then(res, rej);
    return b;
  };
  return {
    auth: {
      getUser: async () => ({ data: { user: { id: userId } }, error: null }),
      getSession: async () => ({ data: { session: { user: { id: userId }, access_token: "t" } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: (table: string) => builder(tables[table]),
    rpc: (name: string) => builder(rpcs[name]),
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel: () => {},
    functions: { invoke: async () => ({ data: null, error: null }) },
  };
}
