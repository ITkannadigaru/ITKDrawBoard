import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let getIconCatalogMetadata;
let matchesIconSearch;
let kubernetesIcons;
let findKubernetesIcon;
let loadLocalAwsIcons;
let wrapIconLabel;
let jpegDimensions;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
  });
  ({ getIconCatalogMetadata, matchesIconSearch } =
    await server.ssrLoadModule("/src/iconCatalog.ts"));
  ({ kubernetesIcons, findKubernetesIcon } =
    await server.ssrLoadModule("/src/kubernetesIcons.ts"));
  ({ loadLocalAwsIcons } = await server.ssrLoadModule("/src/localAwsIcons.ts"));
  ({ wrapIconLabel } = await server.ssrLoadModule("/src/iconLabels.ts"));
  ({ jpegDimensions } = await server.ssrLoadModule("/src/exportDimensions.ts"));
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

test("official Kubernetes icons replace legacy names and retain useful search aliases", () => {
  const pod = findKubernetesIcon("pod");
  assert.equal(pod.name, "Kubernetes Pod");
  assert.match(pod.svg, /<svg/);
  assert.equal(matchesIconSearch("sidecar", [pod.name, ...pod.aliases]), true);
  assert.equal(findKubernetesIcon("serviceaccount").name, "Kubernetes ServiceAccount");
  const daemonSet = kubernetesIcons.find((icon) => icon.name === "Kubernetes DaemonSet");
  assert.match(daemonSet.svg, /<svg/);
  assert.equal(matchesIconSearch("daemon set", [daemonSet.name, ...daemonSet.aliases]), true);
});

test("local AWS manifest is optional but malformed entries fail explicitly", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 404 });
    assert.deepEqual(await loadLocalAwsIcons("./"), []);
    globalThis.fetch = async () => Response.json([{
      path: "Service Icons/Arch_Amazon.svg",
      name: "Amazon Example",
      aliases: ["example"],
    }]);
    const [icon] = await loadLocalAwsIcons("./");
    assert.equal(icon.svgUrl, "./local-aws-icons/files/Service%20Icons/Arch_Amazon.svg");
    assert.equal(matchesIconSearch("example", [icon.name, ...icon.keywords]), true);
    globalThis.fetch = async () => Response.json([{ path: "../outside.svg", name: "Bad", aliases: [] }]);
    await assert.rejects(loadLocalAwsIcons("./"), /manifest is invalid/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("long icon names wrap without losing words", () => {
  const measure = (value) => value.length;
  assert.equal(wrapIconLabel("Kubernetes Pod", 20, measure), "Kubernetes Pod");
  assert.equal(
    wrapIconLabel("Elastic Load Balancing - Application Load Balancer", 20, measure),
    "Elastic Load\nBalancing -\nApplication Load\nBalancer",
  );
  assert.equal(wrapIconLabel("OneVeryLongWord", 4, measure), "OneVeryLongWord");
});

test("JPEG exports scale up while respecting side and pixel limits", () => {
  assert.deepEqual(jpegDimensions(600, 400), { width: 2400, height: 1600, scale: 4 });
  const small = jpegDimensions(120, 100);
  assert.equal(small.width, 2048);
  assert.ok(small.height >= 1706);
  assert.equal(jpegDimensions(162.1787109375, 200.2).height, 2048);
  const wide = jpegDimensions(5000, 1000);
  assert.ok(wide.width <= 8192);
  assert.ok(wide.width * wide.height <= 16_000_000);
  const square = jpegDimensions(3000, 3000);
  assert.equal(square.width, 4000);
  assert.equal(square.height, 4000);
  assert.throws(() => jpegDimensions(0, 100), /invalid dimensions/);
});
