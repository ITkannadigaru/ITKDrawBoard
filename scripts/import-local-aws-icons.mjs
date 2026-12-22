import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

const source = process.argv[2];
if (!source) {
  throw new Error("Usage: node scripts/import-local-aws-icons.mjs <AWS icon package folder>");
}

const root = resolve(source);
const target = resolve("public/local-aws-icons");
const sections = [
  ["Architecture-Service-Icons_", /\/64\/[^/]+\.svg$/],
  ["Resource-Icons_", /_48\.svg$/],
  ["Architecture-Group-Icons_", /\.svg$/],
  ["Category-Icons_", /\/Arch-Category_32\/[^/]+\.svg$/],
];
const aliases = {
  "Arch_Amazon-Elastic-Kubernetes-Service_64.svg": ["EKS", "Amazon EKS", "Kubernetes"],
  "Arch_Amazon-Elastic-Container-Service_64.svg": ["ECS", "Amazon ECS"],
  "Arch_Amazon-Elastic-Container-Registry_64.svg": ["ECR", "Amazon ECR"],
  "Arch_Elastic-Load-Balancing_64.svg": ["ELB", "Elastic Load Balancing (ELB)", "load balancer"],
  "Res_Elastic-Load-Balancing_Application-Load-Balancer_48.svg": ["ALB", "Application Load Balancer (ALB)", "load balancer"],
  "Res_Elastic-Load-Balancing_Network-Load-Balancer_48.svg": ["NLB", "Network Load Balancer (NLB)", "load balancer"],
  "Arch_Amazon-Simple-Storage-Service_64.svg": ["S3", "Amazon S3"],
};

async function* files(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}

const icons = [];
for (const [prefix, pattern] of sections) {
  const section = (await readdir(root, { withFileTypes: true }))
    .find((entry) => entry.isDirectory() && entry.name.startsWith(prefix));
  if (!section) throw new Error(`Missing AWS package directory: ${prefix}`);
  for await (const path of files(join(root, section.name))) {
    const sourcePath = relative(root, path).split(sep).join("/");
    if (!pattern.test(`/${sourcePath}`)) continue;
    const file = basename(path);
    const name = file.replace(/\.svg$/, "").replace(/^(Arch-Category|Arch|Res)_/, "")
      .replace(/_\d+$/, "").replace(/-/g, " ").replace(/_/g, " - ")
      .replace(/\s+/g, " ").trim();
    const destination = join(target, "files", sourcePath);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(path, destination);
    icons.push({ path: sourcePath, name, aliases: aliases[file] ?? [] });
  }
}
if (!icons.length) throw new Error("No SVG icons found in the AWS package.");
icons.sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
await mkdir(target, { recursive: true });
await writeFile(join(target, "manifest.json"), JSON.stringify(icons));
console.log(`Imported ${icons.length} AWS SVG icons locally into ${target}`);
