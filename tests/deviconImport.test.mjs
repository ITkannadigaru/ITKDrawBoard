import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";

const execFileAsync = promisify(execFile);
const script = resolve("scripts/import-local-devicon-icons.mjs");

test("Devicon importer keeps distinct variants, removes identical artwork, and preserves search metadata", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "itkdraw-devicon-test-"));
  try {
    const source = join(workspace, "devicon", "svg-icons");
    await mkdir(source, { recursive: true });
    await writeFile(join(workspace, "devicon", "devicon.json"), JSON.stringify([
      { name: "nodejs", altnames: ["node"], tags: ["javascript"] },
    ]));
    await writeFile(join(workspace, "devicon", "LICENSE"), "license");
    await writeFile(join(source, "nodejs-original.svg"), "<svg/>");
    await writeFile(join(source, "nodejs-plain.svg"), "<svg/>");
    await writeFile(join(source, "nodejs-plain-wordmark.svg"), "<svg>wordmark</svg>");
    await writeFile(join(source, "ignored.txt"), "not an icon");
    await execFileAsync(process.execPath, [script, source], { cwd: workspace });
    const output = join(workspace, "public", "local-devicon-icons");
    const manifest = JSON.parse(await readFile(join(output, "manifest.json"), "utf8"));
    assert.deepEqual(manifest.map((icon) => icon.name), ["Nodejs", "Nodejs"]);
    assert.deepEqual(manifest.map((icon) => icon.path), ["nodejs-original.svg", "nodejs-plain-wordmark.svg"]);
    assert.ok(manifest[0].aliases.includes("node"));
    assert.ok(manifest[0].aliases.includes("javascript"));
    assert.ok(manifest[0].aliases.includes("plain"));
    assert.ok(manifest[1].aliases.includes("plain wordmark"));
    assert.equal(await readFile(join(output, "files", manifest[0].path), "utf8"), "<svg/>");
    assert.equal(await readFile(join(output, "LICENSE"), "utf8"), "license");
    await writeFile(join(source, "unknown-original.svg"), "<svg/>");
    await assert.rejects(execFileAsync(process.execPath, [script, source], { cwd: workspace }), /metadata/);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
