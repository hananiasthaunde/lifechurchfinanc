import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("public/build", { recursive: true });
for (const [source, name] of [
  [
    "@fontsource-variable/roboto/files/roboto-latin-wght-normal.woff2",
    "roboto.woff2",
  ],
  [
    "@fontsource/pacifico/files/pacifico-latin-400-normal.woff2",
    "pacifico.woff2",
  ],
  ["remixicon/fonts/remixicon.woff2", "remixicon.woff2"],
  ["remixicon/fonts/remixicon.css", "remixicon.css"],
  ["@fontsource-variable/roboto/LICENSE", "roboto-license.txt"],
  ["@fontsource/pacifico/LICENSE", "pacifico-license.txt"],
  ["remixicon/License", "remixicon-license.txt"],
])
  copyFileSync("node_modules/" + source, "public/build/" + name);
await build({
  entryPoints: ["src/client.ts"],
  outfile: "public/build/client.js",
  target: "es2022",
  bundle: true,
  minify: true,
});
import "./pdf-assets.ts";
