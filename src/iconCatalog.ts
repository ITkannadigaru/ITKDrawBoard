type CuratedMetadata = {
  name: string;
  keywords: string[];
  description: string;
};

export const ICON_ANCHOR_FLAG = "itkIconAnchor";

const curatedMetadata: Record<string, CuratedMetadata> = {
  "Kubernetes|pod": {
    name: "Kubernetes Pod",
    keywords: [
      "pod",
      "k8s pod",
      "container",
      "workload",
      "sidecar",
      "multi-container",
      "pod with containers",
      "pod with sidecar",
      "pod architecture",
    ],
    description: "The smallest deployable unit in Kubernetes.",
  },
  "Kubernetes|deployment": {
    name: "Kubernetes Deployment",
    keywords: ["pod", "workload", "replicas", "rollout", "k8s"],
    description: "Manages replicated Pods and controlled application rollouts.",
  },
  "Kubernetes|replicaset": {
    name: "Kubernetes ReplicaSet",
    keywords: ["pod", "workload", "replicas", "k8s"],
    description: "Keeps the requested number of Pod replicas running.",
  },
  "Kubernetes|service": {
    name: "Kubernetes Service",
    keywords: ["pod", "network", "endpoint", "cluster ip", "k8s"],
    description: "Provides a stable network endpoint for a group of Pods.",
  },
  "Kubernetes|ingress": {
    name: "Kubernetes Ingress",
    keywords: ["pod", "network", "http", "routing", "k8s"],
    description: "Routes external HTTP or HTTPS traffic into a cluster.",
  },
  "AWS|EKS": {
    name: "Amazon EKS",
    keywords: ["kubernetes", "k8s", "pod", "container", "cluster"],
    description: "Managed Kubernetes service on AWS.",
  },
  "AWS|ECS": {
    name: "Amazon ECS",
    keywords: ["container", "task", "service", "cluster", "workload"],
    description: "AWS container orchestration service.",
  },
  "AWS|ECR": {
    name: "Amazon ECR",
    keywords: ["container", "image", "registry", "docker"],
    description: "Managed container image registry on AWS.",
  },
  "AWS|ELB": {
    name: "Elastic Load Balancing (ELB)",
    keywords: ["elb", "aws load balancer", "load balancing", "elastic load balancer"],
    description: "Distributes traffic across AWS resources.",
  },
  "AWS|ALB": {
    name: "Application Load Balancer (ALB)",
    keywords: ["alb", "aws load balancer", "application load balancing"],
    description: "Routes HTTP and HTTPS traffic across application targets.",
  },
  "AWS|NLB": {
    name: "Network Load Balancer (NLB)",
    keywords: ["nlb", "aws load balancer", "network load balancing"],
    description: "Routes network traffic across targets.",
  },
  "DevOps|git-pull-request": {
    name: "GitHub Pull Request",
    keywords: ["github", "review", "code", "merge", "actions"],
    description: "A proposed change ready for review and discussion.",
  },
};

const normalize = (value: string) =>
  value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function getIconCategory(collection: string) {
  if (/kubernetes/i.test(collection)) {
    return "Kubernetes";
  }
  if (/aws/i.test(collection)) {
    return "AWS";
  }
  if (/dev ops|github/i.test(collection)) {
    return "DevOps";
  }
  if (/azure|cloud/i.test(collection)) {
    return "Cloud";
  }
  if (/architecture|computer/i.test(collection)) {
    return "Architecture";
  }
  if (/storytelling/i.test(collection)) {
    return "Teaching";
  }
  if (/microsoft 365/i.test(collection)) {
    return "Productivity";
  }
  if (/technology/i.test(collection)) {
    return "Technology";
  }
  if (/drwnio/i.test(collection)) {
    return "Diagrams";
  }
  return "General";
}

export function getIconCatalogMetadata(
  collection: string,
  sourceName: string,
  index: number,
) {
  const curated = curatedMetadata[`${getIconCategory(collection)}|${sourceName}`];
  const name =
    curated?.name ||
    sourceName ||
    `${getIconCategory(collection)} icon ${index + 1}`;

  return {
    name,
    category: getIconCategory(collection),
    keywords: curated?.keywords ?? [],
    description:
      curated?.description || `${name} from the ${collection} icon collection.`,
  };
}

export function matchesIconSearch(
  query: string,
  values: readonly string[],
) {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) {
    return true;
  }

  const compactQuery = normalizedQuery.replace(/ /g, "");
  const normalizedValues = values.map(normalize);
  return normalizedValues.some((normalizedValue) => {
    return normalizedValue.includes(normalizedQuery) ||
      normalizedValue.replace(/ /g, "").includes(compactQuery);
  }) || normalizedQuery.split(" ").every((word) =>
    normalizedValues.some((value) => value.split(" ").some((part) => part.startsWith(word))));
}

export function iconNameSearchRank(query: string, name: string) {
  const queryWords = normalize(query).split(" ");
  const search = queryWords.join("");
  const normalizedName = normalize(name);
  const compactName = normalizedName.replace(/ /g, "");
  if (!search) return 0;
  if ((search === "vpc" || search === "virtualprivatecloud") &&
      normalizedName === "amazon vpc virtual private cloud vpc") return -1;
  if (compactName === search) return 0;
  const withoutProvider = normalizedName.replace(/^(amazon|aws|microsoft|azure|google)\s+/, "").replace(/ /g, "");
  if (withoutProvider === search) return 1;
  if (compactName.startsWith(search)) return 2;
  if (withoutProvider.startsWith(search)) return 3;
  const primaryName = normalize(name.split(/\s+-\s+/)[0]);
  const primaryWords = primaryName.split(" ");
  if (queryWords.length > 1 && queryWords.every((word) => primaryWords.includes(word))) {
    return primaryName === normalizedName && queryWords.length === primaryWords.length ? 1 : 4;
  }
  if (primaryName.split(" ").includes(search)) return 4;
  if (primaryName.replace(/ /g, "").includes(search)) return 5;
  if (normalizedName.split(" ").includes(search)) return 7;
  return compactName.includes(search) ? 8 : 10;
}

export function iconSearchRank(query: string, icon: {
  name: string;
  keywords: readonly string[];
}) {
  if (!normalize(query)) return 0;
  const nameRank = iconNameSearchRank(query, icon.name);
  const compactQuery = normalize(query).replace(/ /g, "");
  if (icon.keywords.some((keyword) => normalize(keyword).replace(/ /g, "") === compactQuery)) {
    return Math.min(nameRank, 6);
  }
  if (nameRank === 10 && matchesIconSearch(query, [icon.name])) return 8;
  if (nameRank === 10 && matchesIconSearch(query, icon.keywords)) return 9;
  return nameRank;
}
