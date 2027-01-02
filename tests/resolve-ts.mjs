// Los módulos de src se importan sin extensión; Node la necesita.
import { registerHooks } from "node:module";
registerHooks({
  resolve: (spec, ctx, next) => next(!ctx.parentURL?.includes("/node_modules/") && /^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.ts` : spec, ctx),
});
