import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";

const execFileAsync = promisify(execFile);
const script = resolve("scripts/import-local-azure-icons.mjs");

test("Azure importer copies SVGs with searchable names and rejects missing packages", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "itkdraw-azure-test-"));
  try {
    const source = join(workspace, "package", "Icons", "hybrid + multicloud");
    await mkdir(source, { recursive: true });
    await writeFile(join(source, "10001-icon-service-Kubernetes-Services.svg"), "<svg/>");
    await writeFile(join(source, "10002-icon-service-Container-Registries.svg"), "<svg/>");
    await writeFile(join(source, "ignored.txt"), "not an icon");
    await execFileAsync(process.execPath, [script, join(workspace, "package")], { cwd: workspace });
    const output = join(workspace, "public", "local-azure-icons");
    const manifest = JSON.parse(await readFile(join(output, "manifest.json"), "utf8"));
    assert.equal(manifest.length, 2);
    const aks = manifest.find((icon) => icon.name === "Kubernetes Services");
    assert.ok(aks.aliases.includes("AKS"));
    assert.ok(aks.aliases.includes("hybrid + multicloud"));
    assert.equal(await readFile(join(output, "files", aks.path), "utf8"), "<svg/>");
    assert.ok(manifest.find((icon) => icon.name === "Container Registries").aliases.includes("ACR"));
    await assert.rejects(execFileAsync(process.execPath, [script, join(workspace, "missing")], { cwd: workspace }));
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
