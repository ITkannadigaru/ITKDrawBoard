export type WritingPreset = {
  title: string;
  category: string;
  text: string;
  fontSize: number;
  font: "sans" | "mono" | "hand";
  fill: string;
  color: string;
  width: number;
  height: number;
};

const makePreset = (
  title: string,
  category: string,
  text = `${title}\nClick to edit and add your notes.`,
  options: Partial<WritingPreset> = {},
): WritingPreset => ({
  title,
  category,
  text,
  fontSize: 18,
  font: "sans",
  fill: "#191C24",
  color: "#F1F5F9",
  width: 300,
  height: 150,
  ...options,
});

export const typographyPresets: WritingPreset[] = [
  makePreset("H1 · Architecture title", "Headings", "Architecture title", {
    fontSize: 36,
    width: 620,
    height: 100,
    fill: "transparent",
    color: "#F1F5F9",
  }),
  makePreset("H2 · Major section", "Headings", "Major section heading", {
    fontSize: 30,
    width: 500,
    height: 90,
    fill: "transparent",
    color: "#F1F5F9",
  }),
  makePreset("H3 · Component", "Headings", "Component heading", {
    fontSize: 24,
    width: 380,
    height: 72,
    fill: "transparent",
    color: "#E2E8F0",
  }),
  makePreset("H4 · Subsection", "Headings", "Subsection heading", {
    fontSize: 20,
    width: 320,
    height: 64,
    fill: "transparent",
    color: "#CBD5E1",
  }),
  ...[
    "Paragraph",
    "Small paragraph",
    "Description",
    "Caption",
    "Annotation",
    "Technical note",
  ].map((title) =>
    makePreset(title, "Body", `${title}\nWrite a clear, concise explanation.`, {
      fontSize: title === "Small paragraph" || title === "Caption" ? 14 : 18,
      width: title === "Caption" ? 220 : 320,
      height: title === "Caption" ? 64 : 130,
    }),
  ),
  ...[
    ["Code block", "const service = createService();"],
    ["Terminal output", "$ kubectl get pods\nNAME       READY   STATUS"],
    ["Command line", "kubectl apply -f deployment.yaml"],
    ["YAML · Kubernetes", "apiVersion: apps/v1\nkind: Deployment"],
    ["JSON configuration", '{\n  "replicas": 3\n}'],
    ["Terraform configuration", 'resource "aws_instance" "app" {'],
    ["Log output", "2026-12-22 INFO deployment ready"],
  ].map(([title, sample]) =>
    makePreset(title, "Technical writing", `${title}\n${sample}`, {
      font: "mono",
      fontSize: 15,
      fill: "#0D1117",
      color: "#BAE6FD",
      width: 380,
      height: 160,
    }),
  ),
];

export const writingBlocks: WritingPreset[] = [
  makePreset("Title card", "Writing blocks", "TITLE\nSubtitle or lesson goal", {
    fontSize: 26,
    fill: "#172A3A",
    color: "#BAE6FD",
    width: 360,
    height: 150,
  }),
  makePreset("Information card", "Writing blocks"),
  makePreset("Important note", "Writing blocks", "IMPORTANT\nAdd a key detail.", {
    fill: "#2B271B",
    color: "#FDE68A",
  }),
  makePreset("Warning card", "Writing blocks", "WARNING\nExplain the risk.", {
    fill: "#302319",
    color: "#FDBA74",
  }),
  makePreset("Critical alert", "Writing blocks", "CRITICAL\nDescribe the impact.", {
    fill: "#351D24",
    color: "#FDA4AF",
  }),
  makePreset("Success card", "Writing blocks", "SUCCESS\nRecord the outcome.", {
    fill: "#172B27",
    color: "#86EFAC",
  }),
  ...[
    "Interview question",
    "Interview answer",
    "Real-world example",
    "Step-by-step explanation",
    "Architecture description",
    "Command explanation",
    "Key takeaway",
    "Definition",
    "Comparison",
    "Troubleshooting",
  ].map((title) => makePreset(title, "Writing blocks")),
];

export const teachingPresets: Record<string, WritingPreset[]> = {
  AWS: [
    "AWS service explanation",
    "Architecture overview",
    "Pricing note",
    "Security warning",
    "Deployment workflow",
  ].map((title) => makePreset(title, "AWS", undefined, { fill: "#1C2838" })),
  Kubernetes: [
    "Pod explanation",
    "Deployment explanation",
    "Service types",
    "Ingress flow",
    "ConfigMap / Secret notes",
    "Troubleshooting scenario",
  ].map((title) =>
    makePreset(title, "Kubernetes", undefined, { fill: "#202638" }),
  ),
  DevOps: [
    "CI/CD pipeline explanation",
    "Jenkins pipeline",
    "GitHub Actions workflow",
    "Terraform workflow",
    "GitOps workflow",
    "Monitoring and alerting",
  ].map((title) => makePreset(title, "DevOps", undefined, { fill: "#1D2B2C" })),
  "System Design": [
    "Problem statement",
    "Functional requirements",
    "Non-functional requirements",
    "Architecture decision",
    "Trade-off explanation",
    "Scaling strategy",
    "Failure scenario",
  ].map((title) =>
    makePreset(title, "System Design", undefined, { fill: "#282238" }),
  ),
};

export const presetGroups = [
  { title: "Typography", items: typographyPresets },
  { title: "Reusable writing blocks", items: writingBlocks },
];
