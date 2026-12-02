import { cp, mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { basename, extname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const { webpack } = require("next/dist/compiled/webpack/webpack.js");
const root = resolve(import.meta.dirname, "..");
const stage = await mkdtemp(join(root, ".sites-build-"));
const output = join(root, "dist");
const types = {
  ".csv": "text/csv; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/x-component; charset=utf-8",
};

async function collect(directory, prefix = "") {
  const files = {};
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const url = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(files, await collect(path, url));
    else if (entry.isFile()) files[url] = [types[extname(entry.name)] ?? "application/octet-stream", gzipSync(await readFile(path)).toString("base64")];
  }
  return files;
}

try {
  // Next's static build exports the UI. The Worker supplies the shared POST handler.
  await cp(join(root, "src"), join(stage, "src"), { recursive: true, filter: (path) => basename(path) !== "api" });
  await cp(join(root, "public"), join(stage, "public"), { recursive: true });
  for (const filename of ["package.json", "tsconfig.json", "postcss.config.mjs"]) {
    await cp(join(root, filename), join(stage, filename));
  }
  await symlink(join(root, "node_modules"), join(stage, "node_modules"), "dir");
  await writeFile(join(stage, "next.config.ts"), 'export default { output: "export" };\n');
  const built = spawnSync(process.execPath, [require.resolve("next/dist/bin/next"), "build", "--webpack"], {
    cwd: stage,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    stdio: "inherit",
  });
  if (built.error) throw built.error;
  if (built.status !== 0) throw new Error("Next static export failed.");

  const files = await collect(join(stage, "out"));
  await rm(output, { recursive: true, force: true });
  const compiler = webpack({
    mode: "production",
    target: "webworker",
    entry: join(root, "worker/index.ts"),
    experiments: { outputModule: true },
    output: { path: join(output, "server"), filename: "index.js", library: { type: "module" } },
    resolve: { extensions: [".ts", ".mjs", ".js", ".json"] },
    module: { rules: [{ test: /\.ts$/, exclude: /node_modules/, use: join(root, "scripts/typescript-loader.cjs") }] },
    plugins: [new webpack.DefinePlugin({ STATIC_FILES: JSON.stringify(files) })],
    optimization: { minimize: false },
    performance: false,
  });
  await new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      compiler.close((closeError) => {
        if (error || closeError) reject(error || closeError);
        else if (!stats || stats.hasErrors()) reject(new Error(stats?.toString({ all: false, errors: true }) ?? "Worker compilation failed."));
        else resolve();
      });
    });
  });
  await mkdir(join(output, ".openai"), { recursive: true });
  await cp(join(root, ".openai/hosting.json"), join(output, ".openai/hosting.json"));
  console.log(`Bundled ${Object.keys(files).length} web assets and the glucose API into dist/server/index.js.`);
} finally {
  await rm(stage, { recursive: true, force: true });
}
