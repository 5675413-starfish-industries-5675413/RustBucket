// Upstream's excluded nested test resolves ./adapters/ relative to src/adapters/.
import { registerHooks } from "node:module";
const parent = new URL(
  "../src/adapters/normalized-adapter.test.ts",
  import.meta.url,
).href;
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL === parent &&
      specifier === "./adapters/normalized-adapter.ts"
    )
      return next("./normalized-adapter.ts", context);
    return next(specifier, context);
  },
});
