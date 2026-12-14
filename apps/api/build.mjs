// R-49-01: bundle the API into dist/server.mjs and dist/cli.mjs.
// npm dependencies stay external (installed with --prod on the server);
// the workspace package @tripboard/shared is bundled.
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
)
const external = Object.keys(pkg.dependencies).filter(
  (name) => name !== '@tripboard/shared',
)

await build({
  entryPoints: {
    server: 'src/server.ts',
    cli: 'src/db/cli.ts',
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external,
  banner: {
    js: "import { createRequire as __tbCreateRequire } from 'node:module'; const require = __tbCreateRequire(import.meta.url);",
  },
  logLevel: 'info',
})
