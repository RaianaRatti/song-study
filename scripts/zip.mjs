import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import archiver from "archiver";

const target = process.argv[2] ?? "chrome";
await mkdir("dist/artifacts", { recursive: true });

const out = createWriteStream(`dist/artifacts/song-study-${target}.zip`);
const zip = archiver("zip", { zlib: { level: 9 } });
zip.pipe(out);
zip.directory(`dist/${target}/`, false);
await zip.finalize();
console.log(`wrote dist/artifacts/song-study-${target}.zip`);