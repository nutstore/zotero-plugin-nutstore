import { readFileSync } from 'node:fs'
import process from 'node:process'
import { Build, Config } from 'zotero-plugin-scaffold'

// Scaffold only packs the XPI in production mode, including for test builds.
process.env.NODE_ENV = 'production'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const name = `${pkg.config.addonName} (Test)`
const ctx = await Config.loadConfig({
  dist: '.scaffold/build-test',
  name,
  xpiName: 'nutstore-test',
  build: {
    define: { addonName: name, testBuild: 'true' },
  },
})
const [bundle] = ctx.build.esbuildOptions
bundle.define = { ...bundle.define, __TEST_BUILD__: 'true' }
bundle.outfile = `${ctx.dist}/addon/content/scripts/${ctx.namespace}.js`

await new Build(ctx).run()
