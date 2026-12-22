import jenkins from "./assets/brands/jenkins.svg?raw";
import kubernetesBlack from "./assets/brands/kubernetes-black.svg?raw";
import kubernetesWhite from "./assets/brands/kubernetes-white.svg?raw";
import prometheusBlack from "./assets/brands/prometheus-black.svg?raw";
import prometheusWhite from "./assets/brands/prometheus-white.svg?raw";
import helmBlack from "./assets/brands/helm-black.svg?raw";
import helmWhite from "./assets/brands/helm-white.svg?raw";
import containerdBlack from "./assets/brands/containerd-black.svg?raw";
import containerdWhite from "./assets/brands/containerd-white.svg?raw";
import argo from "./assets/brands/argo-color.svg?raw";
import tekton from "./assets/brands/tekton-color.svg?raw";
import huggingFace from "./assets/brands/huggingface-lobe-color.svg?raw";

export type TechnologyIcon = {
  id: string;
  name: string;
  category: string;
  aliases: string[];
  svg?: string;
  darkSvg?: string;
};

// Only add artwork when its copyright license and applicable brand guidelines
// permit this use. Names without approved artwork remain usable as text labels.
export const technologyIcons: TechnologyIcon[] = [
  { id: "openai", name: "OpenAI / ChatGPT", category: "AI platforms", aliases: ["chat gpt", "gpt"] },
  { id: "anthropic", name: "Anthropic / Claude", category: "AI platforms", aliases: ["claude"] },
  { id: "github-copilot", name: "GitHub Copilot", category: "AI platforms", aliases: ["copilot", "github ai"] },
  { id: "gemini", name: "Google Gemini", category: "AI platforms", aliases: ["gemini", "bard"] },
  { id: "llama", name: "Meta Llama", category: "AI platforms", aliases: ["llama", "llm"] },
  { id: "groq", name: "Groq", category: "AI platforms", aliases: [] },
  { id: "ollama", name: "Ollama", category: "AI platforms", aliases: [] },
  { id: "langchain", name: "LangChain", category: "AI frameworks", aliases: [] },
  { id: "langgraph", name: "LangGraph", category: "AI frameworks", aliases: [] },
  { id: "huggingface", name: "Hugging Face", category: "AI frameworks", aliases: ["huggingface", "hf"], svg: huggingFace },
  { id: "crewai", name: "CrewAI", category: "AI frameworks", aliases: ["crew ai"] },
  { id: "autogen", name: "AutoGen", category: "AI frameworks", aliases: ["microsoft autogen"] },
  { id: "jenkins", name: "Jenkins", category: "CI/CD", aliases: ["jenkins ci"], svg: jenkins },
  { id: "github-actions", name: "GitHub Actions", category: "CI/CD", aliases: ["gha", "github ci"] },
  { id: "gitlab-ci", name: "GitLab CI", category: "CI/CD", aliases: ["gitlab"] },
  { id: "argocd", name: "Argo", category: "CI/CD", aliases: ["argocd", "argo cd"], svg: argo },
  { id: "circleci", name: "CircleCI", category: "CI/CD", aliases: ["circle ci"] },
  { id: "tekton", name: "Tekton", category: "CI/CD", aliases: [], svg: tekton },
  { id: "aws", name: "AWS", category: "Cloud", aliases: ["amazon web services"] },
  { id: "azure", name: "Microsoft Azure", category: "Cloud", aliases: ["azure"] },
  { id: "google-cloud", name: "Google Cloud", category: "Cloud", aliases: ["gcp", "google cloud platform"] },
  { id: "docker", name: "Docker", category: "Containers", aliases: [] },
  { id: "kubernetes", name: "Kubernetes", category: "Containers", aliases: ["k8s"], svg: kubernetesBlack, darkSvg: kubernetesWhite },
  { id: "helm", name: "Helm", category: "Containers", aliases: [], svg: helmBlack, darkSvg: helmWhite },
  { id: "containerd", name: "containerd", category: "Containers", aliases: [], svg: containerdBlack, darkSvg: containerdWhite },
  { id: "prometheus", name: "Prometheus", category: "Monitoring", aliases: ["prom"], svg: prometheusBlack, darkSvg: prometheusWhite },
  { id: "grafana", name: "Grafana", category: "Monitoring", aliases: [] },
  { id: "datadog", name: "Datadog", category: "Monitoring", aliases: ["dd"] },
  { id: "new-relic", name: "New Relic", category: "Monitoring", aliases: ["newrelic"] },
  { id: "postgresql", name: "PostgreSQL", category: "Databases", aliases: ["postgres", "psql"] },
  { id: "mysql", name: "MySQL", category: "Databases", aliases: ["my sql"] },
  { id: "mongodb", name: "MongoDB", category: "Databases", aliases: ["mongo"] },
  { id: "redis", name: "Redis", category: "Databases", aliases: [] },
  { id: "elasticsearch", name: "Elasticsearch", category: "Databases", aliases: ["elastic", "es"] },
  { id: "dynamodb", name: "Amazon DynamoDB", category: "Databases", aliases: ["dynamodb", "dynamo db"] },
  { id: "kafka", name: "Apache Kafka", category: "Messaging", aliases: ["kafka"] },
  { id: "rabbitmq", name: "RabbitMQ", category: "Messaging", aliases: ["rabbit mq"] },
  { id: "sqs", name: "Amazon SQS", category: "Messaging", aliases: ["sqs", "simple queue service"] },
  { id: "python", name: "Python", category: "Programming", aliases: ["py"] },
  { id: "java", name: "Java", category: "Programming", aliases: ["jvm"] },
  { id: "go", name: "Go", category: "Programming", aliases: ["golang"] },
  { id: "nodejs", name: "Node.js", category: "Programming", aliases: ["node", "nodejs"] },
  { id: "react", name: "React", category: "Programming", aliases: ["reactjs"] },
  { id: "typescript", name: "TypeScript", category: "Programming", aliases: ["ts"] },
  { id: "visual-studio-code", name: "Visual Studio Code", category: "Programming", aliases: ["vs code", "vscode"] },
  { id: "terraform", name: "Terraform", category: "Infrastructure", aliases: ["tf"] },
  { id: "ansible", name: "Ansible", category: "Infrastructure", aliases: [] },
  { id: "pulumi", name: "Pulumi", category: "Infrastructure", aliases: [] },
  { id: "linux", name: "Linux", category: "Infrastructure", aliases: ["tux"] },
  { id: "nginx", name: "Nginx", category: "Infrastructure", aliases: ["nginx web server"] },
];
