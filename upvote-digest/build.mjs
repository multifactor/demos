// Builds the page's script, ./public/app.js, from ./page/main.ts. The
// Worker itself is bundled by wrangler.
//
// In the monorepo the `multifactor` package is the SDK's own source; in the
// public copy (github.com/multifactor/demos) it is the npm package, and this
// alias is left out. Another path may be given for the script: a Worker in
// `wrangler dev` restarts when its own page is written again.
import { build } from "esbuild";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sdk = join(here, "../../../sdks/typescript/src");
const alias = existsSync(sdk)
  ? {
      "multifactor/browser": join(sdk, "browser/index.ts"),
      "multifactor/viewer": join(sdk, "viewer/index.ts"),
    }
  : {};

const outfile = process.argv[2] ?? join(here, "public/app.js");
await build({
  entryPoints: [join(here, "page/main.ts")],
  outfile,
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  sourcemap: false,
  legalComments: "none",
  alias,
  logLevel: "warning",
});
console.log(`built ${outfile}`);
