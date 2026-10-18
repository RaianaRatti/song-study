import { build } from "esbuild";
import { readFile, writeFile, mkdir, rm, cp } from "node:fs/promises";

const TARGETS = ["chrome", "firefox"];

function manifestFor(base, target) {
  const m = structuredClone(base);
  if (target === "chrome") {
    m.background = { service_worker: "background.js" };
  } else {
    m.background = { scripts: ["background.js"] };
    m.browser_specific_settings = {
      gecko: {
        id: "pause-n-play@local",
        strict_min_version: "115.0",
        data_collection_permissions: {
          required: ["none"]
        }
      }
    };
  }
  return m;
}

async function buildTarget(base, target) {
  const outdir = `dist/${target}`;
  await rm(outdir, { recursive: true, force: true });
  await mkdir(`${outdir}/popup`, { recursive: true });

  await build({
    entryPoints: {
      background: "src/background/index.js",
      content: "src/content/media-agent.js",
      "popup/popup": "src/popup/popup.js"
    },
    bundle: true,
    format: "iife",
    target: ["chrome110", "firefox115"],
    outdir,
    logLevel: "warning"
  });

  await cp("src/popup/popup.html", `${outdir}/popup/popup.html`);
  await cp("src/popup/popup.css", `${outdir}/popup/popup.css`);
  await cp(
    "node_modules/@fontsource/vt323/files/vt323-latin-400-normal.woff2",
    `${outdir}/popup/vt323.woff2`
  );
  await cp("icons", `${outdir}/icons`, { recursive: true });
  await writeFile(
    `${outdir}/manifest.json`,
    JSON.stringify(manifestFor(base, target), null, 2)
  );
  console.log(`built ${outdir}`);
}

const base = JSON.parse(await readFile("manifest.base.json", "utf8"));
for (const t of TARGETS) await buildTarget(base, t);