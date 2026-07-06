// Dry-run di notify.mjs: intercetta la fetch verso ntfy e stampa il payload.
globalThis.fetch = new Proxy(fetch, {
  apply(target, thisArg, args) {
    if (String(args[0]).includes("ntfy.sh")) {
      console.log("=== PAYLOAD CHE VERREBBE INVIATO A NTFY ===");
      console.log(JSON.stringify(JSON.parse(args[1].body), null, 2));
      return Promise.resolve(new Response("{}", { status: 200 }));
    }
    return Reflect.apply(target, thisArg, args);
  }
});
await import("../scripts/notify.mjs");
