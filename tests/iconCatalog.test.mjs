import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server;
let getIconCatalogMetadata;
let matchesIconSearch;
let iconNameSearchRank;
let iconSearchRank;
let kubernetesIcons;
let findKubernetesIcon;
let loadLocalAwsIcons;
let loadLocalAzureIcons;
let loadLocalBrandIcons;
let loadLocalSvgIcons;
let wrapIconLabel;
let hasIconNameLabel;
let jpegDimensions;

before(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true },
    appType: "custom",
  });
  ({ getIconCatalogMetadata, matchesIconSearch, iconNameSearchRank, iconSearchRank } =
    await server.ssrLoadModule("/src/iconCatalog.ts"));
  ({ kubernetesIcons, findKubernetesIcon } =
    await server.ssrLoadModule("/src/kubernetesIcons.ts"));
  ({ loadLocalAwsIcons } = await server.ssrLoadModule("/src/localAwsIcons.ts"));
  ({ loadLocalAzureIcons } = await server.ssrLoadModule("/src/localAzureIcons.ts"));
  ({ loadLocalBrandIcons } = await server.ssrLoadModule("/src/localBrandIcons.ts"));
  ({ loadLocalSvgIcons } = await server.ssrLoadModule("/src/localSvgIcons.ts"));
  ({ wrapIconLabel, hasIconNameLabel } = await server.ssrLoadModule("/src/iconLabels.ts"));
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
  assert.ok(iconNameSearchRank("vpc", "VPC") < iconNameSearchRank("vpc", "VPC flow logs"));
  assert.ok(iconNameSearchRank("vpc", "VPC flow logs") < iconNameSearchRank("vpc", "Amazon VPC gateway"));
  assert.ok(iconNameSearchRank("vpc", "Amazon VPC gateway") < iconNameSearchRank("vpc", "Amazon Simple Queue Service"));
  assert.ok(iconNameSearchRank("python", "Python (original)") < iconNameSearchRank("python", "IPython (original)"));
  assert.ok(iconNameSearchRank("python", "IPython (original)") < iconNameSearchRank("python", "Tool with matching tag"));
});

test("search ranks primary icons and aliases before related resources", () => {
  const icons = [
    { name: "VPC", keywords: [] },
    { name: "Amazon Simple Storage Service - VPC Access Points", keywords: [] },
    { name: "Amazon VPC - Carrier Gateway", keywords: [] },
    { name: "Amazon VPC - Virtual private cloud VPC", keywords: [] },
    { name: "Virtual private cloud VPC", keywords: [] },
    { name: "Amazon EC2 - Instance", keywords: [] },
    { name: "Amazon EC2", keywords: [] },
    { name: "Amazon Simple Storage Service - S3 Object Lambda", keywords: [] },
    { name: "AWS Lambda", keywords: [] },
    { name: "Amazon Simple Storage Service", keywords: ["S3", "Amazon S3"] },
    { name: "Kubernetes Deployment", keywords: ["pod"] },
    { name: "Kubernetes Pod", keywords: ["pod"] },
  ];
  for (const query of ["vpc", "virtual private cloud"]) {
    const results = icons
      .filter((icon) => matchesIconSearch(query, [icon.name, ...icon.keywords]))
      .sort((a, b) => iconSearchRank(query, a) - iconSearchRank(query, b));
    assert.equal(results[0].name, "Amazon VPC - Virtual private cloud VPC");
  }
  for (const [query, expected] of [
    ["ec2", "Amazon EC2"], ["lambda", "AWS Lambda"],
    ["s3", "Amazon Simple Storage Service"], ["pod", "Kubernetes Pod"],
    ["ec2 amazon", "Amazon EC2"],
  ]) {
    const results = icons.filter((icon) => matchesIconSearch(query, [icon.name, ...icon.keywords]))
      .sort((a, b) => iconSearchRank(query, a) - iconSearchRank(query, b));
    assert.equal(results[0]?.name, expected, query);
  }
  assert.equal(matchesIconSearch("aws ec2", ["Amazon EC2", "AWS"]), true);
  assert.equal(matchesIconSearch("aws ec2", ["Amazon EC2", "Cloud"]), false);
  assert.equal(iconSearchRank("", icons[0]), 0);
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
    globalThis.fetch = async () => Response.json([
      { path: "one.svg", name: "Amazon Example", aliases: ["first"] },
      { path: "two.svg", name: "Amazon Example", aliases: ["second"] },
    ]);
    const duplicates = await loadLocalAwsIcons("./");
    assert.equal(duplicates.length, 1);
    assert.deepEqual(duplicates[0].keywords, ["first", "second"]);
    globalThis.fetch = async () => Response.json([{ path: "../outside.svg", name: "Bad", aliases: [] }]);
    await assert.rejects(loadLocalAwsIcons("./"), /manifest is invalid/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("local Azure icons are optional, searchable, deduplicated and path-checked", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 404 });
    assert.deepEqual(await loadLocalAzureIcons("./"), []);
    globalThis.fetch = async () => Response.json([
      { path: "containers/AKS icon.svg", name: "Kubernetes Services", aliases: ["AKS", "Azure"] },
      { path: "new icons/AKS.svg", name: "Kubernetes Services", aliases: ["container"] },
    ]);
    const icons = await loadLocalAzureIcons("./");
    assert.equal(icons.length, 1);
    assert.equal(icons[0].category, "Azure");
    assert.equal(icons[0].svgUrl, "./local-azure-icons/files/containers/AKS%20icon.svg");
    assert.equal(matchesIconSearch("AKS", [icons[0].name, ...icons[0].keywords]), true);
    assert.deepEqual(icons[0].keywords, ["AKS", "Azure", "container"]);
    globalThis.fetch = async () => Response.json([{ path: "../outside.svg", name: "Bad", aliases: [] }]);
    await assert.rejects(loadLocalAzureIcons("./"), /manifest is invalid/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("existing icon text prevents adding the same name twice", () => {
  assert.equal(hasIconNameLabel("GitHub", [{ type: "text", text: "GitHub" }]), true);
  assert.equal(hasIconNameLabel("GitHub", [{ type: "text", text: "Git\nHub" }]), true);
  assert.equal(hasIconNameLabel("GitHub", [{ type: "text", text: "GitHub Actions" }]), false);
  assert.equal(hasIconNameLabel("GitHub", [{ type: "rectangle" }]), false);
});

test("local brand images are optional and reject unsafe paths", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 404 });
    assert.equal((await loadLocalBrandIcons("./")).size, 0);
    globalThis.fetch = async () => Response.json({
      chatgpt: "chatgpt.png",
      terraform: "terraform.png",
      docker: "docker.png",
    });
    const icons = await loadLocalBrandIcons("./");
    assert.equal(icons.get("chatgpt"), "./local-brand-icons/chatgpt.png");
    assert.equal(icons.get("terraform"), "./local-brand-icons/terraform.png");
    assert.equal(icons.get("docker"), "./local-brand-icons/docker.png");
    globalThis.fetch = async () => Response.json({ github: "../github.png" });
    await assert.rejects(loadLocalBrandIcons("./"), /invalid/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("desktop index fallback is treated as a missing optional manifest", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const index = '<!doctype html><html><head><title>ITKDraw Board</title></head><body><div id="root"></div></body></html>';
    globalThis.fetch = async () => new Response(index, { headers: { "content-type": "application/json" } });
    assert.deepEqual(await loadLocalAwsIcons("./"), []);
    assert.deepEqual(await loadLocalAzureIcons("./"), []);
    assert.equal((await loadLocalBrandIcons("./")).size, 0);

    globalThis.fetch = async () => new Response("{invalid", { headers: { "content-type": "application/json" } });
    await assert.rejects(loadLocalAwsIcons("./"), /invalid JSON/);
    await assert.rejects(loadLocalBrandIcons("./"), /invalid JSON/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("local Devicon variants are searchable SVGs in the Development category", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json([
      { path: "nodejs-original.svg", name: "Nodejs", aliases: ["node", "javascript"] },
      { path: "nodejs-plain.svg", name: "Nodejs", aliases: ["node"] },
    ]);
    const icons = await loadLocalSvgIcons("./", "Devicon");
    assert.equal(icons.length, 2);
    assert.equal(icons[0].category, "Development");
    assert.equal(icons[0].variant, "original");
    assert.equal(icons[1].variant, "plain");
    assert.equal(icons[0].svgUrl, "./local-devicon-icons/files/nodejs-original.svg");
    assert.ok(matchesIconSearch("javascript", [icons[0].name, ...icons[0].keywords]));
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
