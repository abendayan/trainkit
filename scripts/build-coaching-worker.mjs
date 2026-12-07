// Server-only build: no client config, env defines, or public output.
import {build} from "vite";
await build({configFile:false,publicDir:false,build:{ssr:"src/coaching/scheduledReview.ts",outDir:"server/generated",emptyOutDir:true,minify:false,rolldownOptions:{output:{entryFileNames:"coaching-review.mjs"}}}});
