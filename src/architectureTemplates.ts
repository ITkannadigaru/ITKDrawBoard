import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  FONT_FAMILY,
  getCommonBounds,
  getDataURL,
} from "@excalidraw/excalidraw";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  FileId,
} from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawAPI } from "./excalidrawTypes";
import { loadLocalPng } from "./localPng";

type ArchitectureIcon = {
  category: string;
  name: string;
  item?: { elements: readonly ExcalidrawElement[]; name?: string };
  svgUrl?: string;
  imageUrl?: string;
  labelInImage?: boolean;
  keywords: readonly string[];
};

type Placement = {
  key: string;
  label: string;
  x: number;
  y: number;
  icon?: ArchitectureIcon;
  cardColor?: string;
};

type DiagramNode = {
  key: string;
  anchor: ExcalidrawElement;
  elements: ExcalidrawElement[];
  x: number;
  y: number;
  width: number;
  height: number;
};

type Connection = {
  from: string;
  to: string;
  color?: string;
  strokeStyle?: "solid" | "dashed" | "dotted";
};

const normalize = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, "");

function findIcon(
  icons: readonly ArchitectureIcon[],
  names: readonly string[],
  category?: string,
) {
  const desiredNames = new Set(names.map(normalize));
  return (
    icons.find(
      (icon) =>
        (!category || icon.category === category) &&
        (desiredNames.has(normalize(icon.name)) ||
          Boolean(icon.item?.name && desiredNames.has(normalize(icon.item.name))) ||
          icon.keywords.some((keyword) => desiredNames.has(normalize(keyword)))),
    ) ??
    icons.find((icon) => desiredNames.has(normalize(icon.name)) ||
      Boolean(icon.item?.name && desiredNames.has(normalize(icon.item.name))) ||
      icon.keywords.some((keyword) => desiredNames.has(normalize(keyword))))
  );
}

function createText(
  text: string,
  x: number,
  y: number,
  width: number,
  fontSize = 14,
  color = "#F1F5F9",
  fontFamily: number = FONT_FAMILY.Helvetica,
) {
  return convertToExcalidrawElements([
    {
      type: "text",
      x,
      y,
      width,
      height: Math.max(28, fontSize * 2),
      text,
      fontSize,
      fontFamily,
      strokeColor: color,
      backgroundColor: "transparent",
      textAlign: "center",
      verticalAlign: "top",
    },
  ]);
}

function createContainer(
  title: string,
  x: number,
  y: number,
  width: number,
  height: number,
  strokeColor = "#475569",
) {
  return convertToExcalidrawElements([
    {
      type: "rectangle",
      x,
      y,
      width,
      height,
      backgroundColor: "#151922",
      fillStyle: "solid",
      strokeColor,
      strokeWidth: 1.5,
      roundness: { type: 3 },
      label: {
        text: title,
        fontSize: 16,
        fontFamily: FONT_FAMILY.Helvetica,
        strokeColor: "#CBD5E1",
        textAlign: "left",
        verticalAlign: "top",
      },
    },
  ]);
}

function cloneIconElements(
  source: readonly ExcalidrawElement[],
  centerX: number,
  centerY: number,
  groupId: string,
) {
  const artwork = source.filter((element) => element.type !== "text");
  if (!artwork.length) {
    return [];
  }

  const [minX, minY, maxX, maxY] = getCommonBounds(artwork);
  const sourceWidth = Math.max(1, maxX - minX);
  const sourceHeight = Math.max(1, maxY - minY);
  const targetSize = 66;
  const scale = Math.min(targetSize / sourceWidth, targetSize / sourceHeight);
  const idMap = new Map<string, string>();
  for (const element of artwork) {
    idMap.set(element.id, crypto.randomUUID());
    for (const oldGroupId of element.groupIds) {
      if (!idMap.has(oldGroupId)) {
        idMap.set(oldGroupId, crypto.randomUUID());
      }
    }
  }

  const left = centerX - (sourceWidth * scale) / 2;
  const top = centerY - (sourceHeight * scale) / 2;

  return artwork.map((element) => ({
    ...element,
    id: idMap.get(element.id)!,
    x: left + (element.x - minX) * scale,
    y: top + (element.y - minY) * scale,
    width: element.width * scale,
    height: element.height * scale,
    groupIds: [...element.groupIds.map((id) => idMap.get(id) ?? id), groupId],
    boundElements:
      element.boundElements
        ?.filter(({ id }) => idMap.has(id))
        .map((boundElement) => ({
          ...boundElement,
          id: idMap.get(boundElement.id)!,
        })) ?? null,
    frameId: element.frameId
      ? idMap.get(element.frameId) ?? element.frameId
      : null,
    ...("points" in element
      ? {
          points: element.points.map(([x, y]) => [x * scale, y * scale]),
        }
      : {}),
    ...("startBinding" in element
      ? {
          startBinding: element.startBinding
            ? {
                ...element.startBinding,
                elementId:
                  idMap.get(element.startBinding.elementId) ??
                  element.startBinding.elementId,
              }
            : null,
        }
      : {}),
    ...("endBinding" in element
      ? {
          endBinding: element.endBinding
            ? {
                ...element.endBinding,
                elementId:
                  idMap.get(element.endBinding.elementId) ??
                  element.endBinding.elementId,
              }
            : null,
        }
      : {}),
  }));
}

type TemplateImage = { id: FileId; width: number; height: number };

async function prepareTemplateImages(
  api: ExcalidrawAPI,
  placements: readonly Placement[],
  isCurrentPage: () => boolean,
) {
  const pngUrls = new Set(placements.flatMap(({ icon }) => icon?.imageUrl ? [icon.imageUrl] : []));
  const urls = [...new Set(placements.flatMap(({ icon }) => {
    const url = icon?.imageUrl ?? icon?.svgUrl;
    return url ? [url] : [];
  }))];
  const images = await Promise.all(urls.map(async (url) => {
    if (pngUrls.has(url)) {
      const png = await loadLocalPng(url);
      const scale = 66 / Math.max(png.width, png.height);
      const id = crypto.randomUUID() as FileId;
      return {
        url,
        image: { id, width: png.width * scale, height: png.height * scale },
        file: { id, dataURL: png.dataURL, mimeType: png.mimeType, created: Date.now() },
      };
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load template icon: ${response.status}`);
    const svg = await response.text();
    const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
    if (root.localName !== "svg" || root.querySelector("parsererror")) {
      throw new Error("A template icon is not a valid SVG.");
    }
    const viewBox = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
    const sourceWidth = viewBox?.[2] ?? Number.parseFloat(root.getAttribute("width") ?? "");
    const sourceHeight = viewBox?.[3] ?? Number.parseFloat(root.getAttribute("height") ?? "");
    const hasDimensions = sourceWidth > 0 && sourceHeight > 0;
    const scale = hasDimensions ? 66 / Math.max(sourceWidth, sourceHeight) : 1;
    const id = crypto.randomUUID() as FileId;
    return {
      url,
      image: { id, width: hasDimensions ? sourceWidth * scale : 66, height: hasDimensions ? sourceHeight * scale : 66 },
      file: { id, dataURL: await getDataURL(new Blob([svg], { type: "image/svg+xml" })), mimeType: "image/svg+xml" as const, created: Date.now() },
    };
  }));
  if (!isCurrentPage()) throw new Error("The page changed before the template could be inserted.");
  api.addFiles(images.map(({ file }) => file));
  return new Map(images.map(({ url, image }) => [url, image]));
}

function createNode(placement: Placement, images: ReadonlyMap<string, TemplateImage>): DiagramNode {
  const groupId = crypto.randomUUID();
  if (placement.icon) {
    const anchor = convertToExcalidrawElements([
      {
        type: "rectangle",
        x: placement.x - 44,
        y: placement.y - 36,
        width: 88,
        height: 72,
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeColor: "#111318",
        strokeWidth: 0,
        opacity: 0,
        roundness: { type: 3 },
      },
    ])[0];
    if (!anchor || anchor.type !== "rectangle") {
      throw new Error(`Unable to create an anchor for ${placement.label}.`);
    }

    const groupedAnchor = { ...anchor, groupIds: [groupId] };
    const imageUrl = placement.icon.imageUrl ?? placement.icon.svgUrl;
    const image = imageUrl ? images.get(imageUrl) : undefined;
    if (imageUrl && !image) throw new Error(`Unable to load ${placement.label}.`);
    const artwork = image
      ? convertToExcalidrawElements([{
          type: "image",
          x: placement.x - image.width / 2,
          y: placement.y - image.height / 2,
          width: image.width,
          height: image.height,
          fileId: image.id,
          status: "saved",
        }]).map((element) => ({ ...element, groupIds: [groupId] }))
      : cloneIconElements(placement.icon.item?.elements ?? [], placement.x, placement.y, groupId);
    const label = placement.icon.labelInImage && normalize(placement.label) === normalize(placement.icon.name)
      ? []
      : createText(
          placement.label,
          placement.x - 78,
          placement.y + 42,
          156,
          13,
          "#E2E8F0",
          FONT_FAMILY.Cascadia,
        ).map((element) => ({ ...element, groupIds: [groupId] }));

    return {
      key: placement.key,
      anchor: groupedAnchor,
      elements: [groupedAnchor, ...artwork, ...label],
      x: placement.x,
      y: placement.y,
      width: 88,
      height: 72,
    };
  }

  const card = convertToExcalidrawElements([
    {
      type: "rectangle",
      x: placement.x - 68,
      y: placement.y - 34,
      width: 136,
      height: 68,
      backgroundColor: placement.cardColor ?? "#191C24",
      fillStyle: "solid",
      strokeColor: "#38BDF8",
      strokeWidth: 1.5,
      roundness: { type: 3 },
      label: {
        text: placement.label,
        fontSize: 15,
        fontFamily: FONT_FAMILY.Helvetica,
        strokeColor: "#F1F5F9",
        textAlign: "center",
        verticalAlign: "middle",
      },
    },
  ]);
  const anchor = card.find((element) => element.type === "rectangle");
  if (!anchor) {
    throw new Error(`Unable to create the ${placement.label} node.`);
  }
  const groupedElements = card.map((element) => ({
    ...element,
    groupIds: [...element.groupIds, groupId],
  }));
  const groupedAnchor =
    groupedElements.find((element) => element.id === anchor.id) ?? anchor;

  return {
    key: placement.key,
    anchor: groupedAnchor,
    elements: groupedElements,
    x: placement.x,
    y: placement.y,
    width: 136,
    height: 68,
  };
}

function getBoundaryPoint(node: DiagramNode, other: DiagramNode) {
  const dx = other.x - node.x;
  const dy = other.y - node.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return {
      x: node.x + Math.sign(dx || 1) * node.width / 2,
      y: node.y,
    };
  }
  return {
    x: node.x,
    y: node.y + Math.sign(dy || 1) * node.height / 2,
  };
}

function createConnections(
  nodes: readonly DiagramNode[],
  connections: readonly Connection[],
) {
  const nodeByKey = new Map(nodes.map((node) => [node.key, node]));
  const arrows: ExcalidrawArrowElement[] = [];
  const boundArrows = new Map<string, { id: string; type: "arrow" }[]>();

  for (const connection of connections) {
    const source = nodeByKey.get(connection.from);
    const target = nodeByKey.get(connection.to);
    if (!source || !target) {
      throw new Error(
        `Architecture template connection is missing a node: ${connection.from} → ${connection.to}.`,
      );
    }
    const start = getBoundaryPoint(source, target);
    const end = getBoundaryPoint(target, source);
    const minX = Math.min(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const created = convertToExcalidrawElements([
      {
        type: "arrow",
        x: minX,
        y: minY,
        points: [
          [start.x - minX, start.y - minY],
          [end.x - minX, end.y - minY],
        ],
        strokeColor: connection.color ?? "#94A3B8",
        strokeWidth: 1.5,
        strokeStyle: connection.strokeStyle ?? "solid",
        roughness: 0,
        endArrowhead: "arrow",
      },
    ]);
    const candidate = created.find((element) => element.type === "arrow");
    if (!candidate || candidate.type !== "arrow") {
      throw new Error("Unable to create an architecture connector.");
    }
    const arrow = candidate as ExcalidrawArrowElement;
    arrows.push({
      ...arrow,
      startBinding: { elementId: source.anchor.id, focus: 0, gap: 1 },
      endBinding: { elementId: target.anchor.id, focus: 0, gap: 1 },
      customData: { architectureTemplateConnector: true },
    });
    for (const anchor of [source.anchor, target.anchor]) {
      const current = boundArrows.get(anchor.id) ?? [];
      boundArrows.set(anchor.id, [
        ...current,
        { id: arrow.id, type: "arrow" },
      ]);
    }
  }

  return {
    arrows,
    boundArrows,
  };
}

function addTemplate(
  api: ExcalidrawAPI,
  nodes: DiagramNode[],
  surroundingElements: ExcalidrawElement[],
  connections: Connection[],
  dropPosition?: { x: number; y: number },
) {
  const { arrows, boundArrows } = createConnections(nodes, connections);
  const elements = [
    ...surroundingElements,
    ...nodes.flatMap((node) => node.elements),
    ...arrows,
  ].map((element) => {
    const refs = boundArrows.get(element.id);
    return refs
      ? {
          ...element,
          boundElements: [...(element.boundElements ?? []), ...refs],
        }
      : element;
  });

  const [x1, y1, x2, y2] = getCommonBounds(elements);
  const inserted = dropPosition
    ? elements.map((element) => ({
        ...element,
        x: element.x + dropPosition.x - (x1 + x2) / 2,
        y: element.y + dropPosition.y - (y1 + y2) / 2,
      }))
    : elements;
  api.updateScene({
    elements: [...api.getSceneElements(), ...inserted],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  if (!dropPosition) api.scrollToContent(inserted, { fitToContent: true, duration: 350 });
}

async function addGitOpsPipeline(
  api: ExcalidrawAPI,
  icons: readonly ArchitectureIcon[],
  isCurrentPage: () => boolean,
  dropPosition?: { x: number; y: number },
) {
  const { width, height, scrollX, scrollY, zoom } = api.getAppState();
  const centerX = (width / 2 - scrollX) / zoom.value;
  const centerY = (height / 2 - scrollY) / zoom.value;
  const rows = [
    { service: "Frontend", offsetY: -230 },
    { service: "Backend", offsetY: -50 },
    { service: "Worker", offsetY: 130 },
  ];
  const placements: Placement[] = [];

  for (const { service, offsetY } of rows) {
    placements.push(
      {
        key: `${service}-developer`,
        label: `${service} team`,
        icon: findIcon(icons, ["User"], "Architecture"),
        x: centerX - 650,
        y: centerY + offsetY,
      },
      {
        key: `${service}-github`,
        label: "GitHub source",
        icon: findIcon(icons, ["GitHub"], "Architecture"),
        x: centerX - 420,
        y: centerY + offsetY,
      },
      {
        key: `${service}-ci`,
        label: "CI · build & test",
        icon: findIcon(icons, ["AWS CodePipeline", "CodePipeline"], "AWS"),
        x: centerX - 190,
        y: centerY + offsetY,
      },
      {
        key: `${service}-docker`,
        label: "Docker image",
        icon: findIcon(icons, ["Docker"], "Architecture"),
        x: centerX + 40,
        y: centerY + offsetY,
      },
      {
        key: `${service}-ecr`,
        label: "Amazon ECR",
        icon: findIcon(icons, ["Amazon ECR", "ECR"], "AWS"),
        x: centerX + 270,
        y: centerY + offsetY,
      },
    );
  }

  placements.push(
    {
      key: "gitops-repository",
      label: "GitOps repository",
      icon: findIcon(icons, ["GitHub"], "Architecture"),
      x: centerX + 500,
      y: centerY + 330,
    },
    {
      key: "manifest",
      label: "Deployment manifest",
      x: centerX + 700,
      y: centerY + 330,
      cardColor: "#18232C",
    },
    {
      key: "argo-cd",
      label: "Argo CD",
      x: centerX + 900,
      y: centerY + 330,
      cardColor: "#2A1D22",
    },
    {
      key: "eks-cluster",
      label: "Amazon EKS",
      icon: findIcon(icons, ["Amazon EKS", "EKS"], "AWS"),
      x: centerX + 1110,
      y: centerY + 330,
    },
  );

  const images = await prepareTemplateImages(api, placements, isCurrentPage);
  const nodes = placements.map((placement) => createNode(placement, images));
  const connections: Connection[] = [];
  for (const { service } of rows) {
    connections.push(
      { from: `${service}-developer`, to: `${service}-github` },
      { from: `${service}-github`, to: `${service}-ci` },
      { from: `${service}-ci`, to: `${service}-docker` },
      { from: `${service}-docker`, to: `${service}-ecr` },
      {
        from: `${service}-ecr`,
        to: "eks-cluster",
        color: "#64748B",
      },
    );
  }
  connections.push(
    {
      from: "gitops-repository",
      to: "manifest",
      color: "#F87171",
    },
    { from: "manifest", to: "argo-cd", color: "#F87171" },
    { from: "argo-cd", to: "eks-cluster", color: "#F87171" },
  );

  const labels = [
    ...createText(
      "GITOPS CI/CD · MULTI-SERVICE DELIVERY",
      centerX - 560,
      centerY - 355,
      1120,
      22,
    ),
    ...createText(
      "Each service builds independently; GitOps applies the desired state to Kubernetes.",
      centerX - 560,
      centerY - 323,
      1120,
      13,
      "#A1AAB8",
    ),
    ...createText(
      "BUILD AND PUBLISH",
      centerX - 660,
      centerY - 290,
      960,
      12,
      "#7DD3FC",
    ),
    ...createText(
      "GITOPS DEPLOYMENT",
      centerX + 400,
      centerY + 245,
      820,
      12,
      "#FCA5A5",
    ),
  ];

  addTemplate(api, nodes, labels, connections, dropPosition);
}

async function addAwsKubernetesArchitecture(
  api: ExcalidrawAPI,
  icons: readonly ArchitectureIcon[],
  isCurrentPage: () => boolean,
  dropPosition?: { x: number; y: number },
) {
  const { width, height, scrollX, scrollY, zoom } = api.getAppState();
  const centerX = (width / 2 - scrollX) / zoom.value;
  const centerY = (height / 2 - scrollY) / zoom.value;
  const placements: Placement[] = [
    {
      key: "devops",
      label: "DevOps",
      icon: findIcon(icons, ["User"], "Architecture"),
      x: centerX - 650,
      y: centerY - 40,
    },
    {
      key: "source",
      label: "GitHub",
      icon: findIcon(icons, ["GitHub"], "Architecture"),
      x: centerX - 420,
      y: centerY - 40,
    },
    {
      key: "terraform",
      label: "Terraform · provision",
      icon: findIcon(icons, ["Terraform"], "Infrastructure"),
      x: centerX - 200,
      y: centerY - 40,
      cardColor: "#211A29",
    },
    {
      key: "alb",
      label: "Application Load Balancer",
      icon: findIcon(icons, ["Application Load Balancer (ALB)", "ALB"], "AWS"),
      x: centerX + 100,
      y: centerY - 195,
    },
    {
      key: "autoscaling",
      label: "EC2 Auto Scaling",
      icon: findIcon(icons, ["Amazon EC2 Auto Scaling", "EC2 Auto Scaling"], "AWS"),
      x: centerX + 340,
      y: centerY - 195,
    },
    {
      key: "eks",
      label: "Amazon EKS",
      icon: findIcon(icons, ["Amazon EKS", "EKS"], "AWS"),
      x: centerX + 600,
      y: centerY - 195,
    },
    {
      key: "deployment",
      label: "Kubernetes Deployment",
      icon: findIcon(icons, ["Kubernetes Deployment", "deployment"], "Kubernetes"),
      x: centerX + 600,
      y: centerY - 25,
    },
    {
      key: "pod-a",
      label: "Pod A",
      icon: findIcon(icons, ["Kubernetes Pod", "pod"], "Kubernetes"),
      x: centerX + 470,
      y: centerY + 115,
    },
    {
      key: "pod-b",
      label: "Pod B",
      icon: findIcon(icons, ["Kubernetes Pod", "pod"], "Kubernetes"),
      x: centerX + 600,
      y: centerY + 115,
    },
    {
      key: "pod-c",
      label: "Pod C",
      icon: findIcon(icons, ["Kubernetes Pod", "pod"], "Kubernetes"),
      x: centerX + 730,
      y: centerY + 115,
    },
    {
      key: "rds",
      label: "Amazon RDS",
      icon: findIcon(icons, ["Amazon RDS", "RDS"], "AWS"),
      x: centerX + 100,
      y: centerY + 145,
    },
    {
      key: "dynamodb",
      label: "DynamoDB",
      icon: findIcon(icons, ["Amazon DynamoDB", "DynamoDB"], "AWS"),
      x: centerX + 280,
      y: centerY + 145,
    },
    {
      key: "s3",
      label: "Amazon S3",
      icon: findIcon(icons, ["S3"], "AWS"),
      x: centerX + 100,
      y: centerY + 270,
    },
    {
      key: "cloudwatch",
      label: "CloudWatch",
      icon: findIcon(icons, ["Amazon CloudWatch", "CloudWatch"], "AWS"),
      x: centerX + 780,
      y: centerY - 10,
    },
  ];

  const images = await prepareTemplateImages(api, placements, isCurrentPage);
  const nodes = placements.map((placement) => createNode(placement, images));
  const vpc = createContainer(
    "AWS VPC · private application network",
    centerX - 50,
    centerY - 315,
    910,
    650,
    "#64748B",
  );
  const cluster = createContainer(
    "EKS CLUSTER",
    centerX + 390,
    centerY - 90,
    405,
    340,
    "#38BDF8",
  );
  const connections: Connection[] = [
    { from: "devops", to: "source" },
    { from: "source", to: "terraform" },
    { from: "terraform", to: "alb", color: "#38BDF8" },
    { from: "alb", to: "autoscaling" },
    { from: "autoscaling", to: "eks" },
    { from: "eks", to: "deployment", color: "#38BDF8" },
    { from: "deployment", to: "pod-a", color: "#38BDF8" },
    { from: "deployment", to: "pod-b", color: "#38BDF8" },
    { from: "deployment", to: "pod-c", color: "#38BDF8" },
    { from: "pod-a", to: "rds" },
    { from: "pod-b", to: "dynamodb" },
    { from: "pod-c", to: "s3" },
    { from: "autoscaling", to: "cloudwatch", color: "#4ADE80" },
    { from: "eks", to: "cloudwatch", color: "#4ADE80" },
  ];
  const labels = [
    ...createText(
      "AWS · KUBERNETES APPLICATION PLATFORM",
      centerX - 570,
      centerY - 375,
      1140,
      22,
    ),
    ...createText(
      "Infrastructure as code provisions the network; Kubernetes runs and scales the services.",
      centerX - 570,
      centerY - 343,
      1140,
      13,
      "#A1AAB8",
    ),
  ];

  addTemplate(api, nodes, [...vpc, ...cluster, ...labels], connections, dropPosition);
}

export async function addArchitectureTemplate(
  api: ExcalidrawAPI,
  icons: readonly ArchitectureIcon[],
  template: "gitops" | "aws-kubernetes",
  isCurrentPage: () => boolean,
  dropPosition?: { x: number; y: number },
) {
  await document.fonts.load("13px Cascadia");
  if (!isCurrentPage()) throw new Error("The page changed before the template could be inserted.");
  if (template === "gitops") {
    await addGitOpsPipeline(api, icons, isCurrentPage, dropPosition);
  } else {
    await addAwsKubernetesArchitecture(api, icons, isCurrentPage, dropPosition);
  }
}
