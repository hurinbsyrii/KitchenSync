import {
  copyFile,
  cp,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const destination = join(root, "public", "receipt-ocr");
const packageRoot = (name) => dirname(require.resolve(`${name}/package.json`));
await mkdir(destination, { recursive: true });
const tesseract = packageRoot("tesseract.js");
const core = packageRoot("tesseract.js-core");
const pdf = packageRoot("pdfjs-dist");
await copyFile(
  join(tesseract, "dist", "worker.min.js"),
  join(destination, "worker.min.js"),
);
await mkdir(join(destination, "core"), { recursive: true });
for (const name of await readdir(core))
  if (name.endsWith(".wasm") || name.endsWith(".wasm.js"))
    await copyFile(join(core, name), join(destination, "core", name));
await mkdir(join(destination, "lang"), { recursive: true });
await copyFile(
  join(packageRoot("@tesseract.js-data/eng"), "4.0.0", "eng.traineddata.gz"),
  join(destination, "lang", "eng.traineddata.gz"),
);
for (const name of ["pdf.worker.min.mjs", "pdf.renderer.min.mjs"])
  await copyFile(join(pdf, "legacy", "build", name), join(destination, name));
for (const name of ["cmaps", "standard_fonts", "wasm"])
  await cp(join(pdf, name), join(destination, name), { recursive: true });
for (const [name, source] of [
  ["TESSERACT", tesseract],
  ["TESSERACT_CORE", core],
  ["PDFJS", pdf],
]) {
  const license = (await readdir(source)).find((entry) =>
    /^LICENSE(?:\.|$)/i.test(entry),
  );
  if (license)
    await copyFile(join(source, license), join(destination, `${name}_LICENSE`));
}
const versions = {};
for (const name of [
  "tesseract.js",
  "tesseract.js-core",
  "@tesseract.js-data/eng",
  "pdfjs-dist",
])
  versions[name] = JSON.parse(
    await readFile(join(packageRoot(name), "package.json"), "utf8"),
  ).version;
await writeFile(
  join(destination, "versions.json"),
  JSON.stringify(versions, null, 2),
);
console.log("Prepared local OCR workers, WASM, language data, and PDF assets.");
