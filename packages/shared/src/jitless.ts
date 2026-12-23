import { z } from 'zod'

// R-63-07: the web app's Content-Security-Policy forbids eval. Zod would probe
// for it, and the browser reports even the caught attempt as a violation. Import
// this before anything that builds a schema.
z.config({ jitless: true })
