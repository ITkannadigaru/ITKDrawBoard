import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let getIconCatalogMetadata;
let matchesIconSearch;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
  });
  ({ getIconCatalogMetadata, matchesIconSearch } =
    await server.ssrLoadModule("/src/iconCatalog.ts"));
});

after(async () => {
  await server?.close();
});

test("existing AWS load balancers are searchable by full name and abbreviation", async () => {
  const library = JSON.parse(await readFile("icons/aws-architecture-icons.excalidrawlib", "utf8"));
  const icons = library.libraryItems
    .filter((item) => ["ELB", "ALB", "NLB"].includes(item.name))
    .map((item) => ({
      sourceName: item.name,
      ...getIconCatalogMetadata("Aws Architecture Icons", item.name, 0),
    }));

  assert.equal(icons.length, 3);
  const search = (query) => icons
    .filter((icon) => matchesIconSearch(query, [icon.name, icon.category, icon.description, ...icon.keywords]))
    .map((icon) => icon.sourceName)
    .sort();
  for (const query of ["load", "load balancer", "loadbalancer", "AWS load balancer"]) {
    assert.deepEqual(search(query), ["ALB", "ELB", "NLB"]);
  }
  assert.deepEqual(search("application load balancer"), ["ALB"]);
  assert.deepEqual(search("network load balancer"), ["NLB"]);
  assert.deepEqual(search("ELB"), ["ELB"]);
});

test("search ignores spacing and punctuation without matching unrelated names", () => {
  assert.equal(matchesIconSearch("loadbalancer", ["Load-Balancer"]), true);
  assert.equal(matchesIconSearch("load balancer", ["LoadBalancer"]), true);
  assert.equal(matchesIconSearch("loadbalancer", ["Network Gateway"]), false);
});
