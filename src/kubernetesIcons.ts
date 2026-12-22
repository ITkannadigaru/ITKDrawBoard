const svgFiles = import.meta.glob<string>("./assets/kubernetes/**/*.svg", {
  eager: true,
  import: "default",
  query: "?raw",
});

type KubernetesIconDefinition = {
  file: string;
  name: string;
  aliases: string[];
  legacyName?: string;
};

const definitions: KubernetesIconDefinition[] = [
  { file: "resources/pod", name: "Kubernetes Pod", aliases: ["pod", "container", "sidecar", "workload"], legacyName: "pod" },
  { file: "resources/deploy", name: "Kubernetes Deployment", aliases: ["deployment", "deploy", "rollout", "workload"], legacyName: "deployment" },
  { file: "resources/rs", name: "Kubernetes ReplicaSet", aliases: ["replicaset", "replicas", "rs"], legacyName: "replicaset" },
  { file: "resources/svc", name: "Kubernetes Service", aliases: ["service", "svc", "network", "cluster ip"], legacyName: "service" },
  { file: "resources/ing", name: "Kubernetes Ingress", aliases: ["ingress", "ing", "routing"], legacyName: "ingress" },
  { file: "resources/cm", name: "Kubernetes ConfigMap", aliases: ["configmap", "config map", "cm"], legacyName: "configmap" },
  { file: "resources/secret", name: "Kubernetes Secret", aliases: ["secret"], legacyName: "secret" },
  { file: "resources/ns", name: "Kubernetes Namespace", aliases: ["namespace", "ns"], legacyName: "namespace" },
  { file: "resources/job", name: "Kubernetes Job", aliases: ["job"], legacyName: "job" },
  { file: "resources/cronjob", name: "Kubernetes CronJob", aliases: ["cronjob", "cron job"], legacyName: "cronjob" },
  { file: "resources/hpa", name: "Kubernetes Horizontal Pod Autoscaler", aliases: ["hpa", "autoscaling", "autoscaler"], legacyName: "hpa" },
  { file: "resources/crd", name: "Kubernetes Custom Resource Definition", aliases: ["crd", "custom resource"], legacyName: "crd" },
  { file: "resources/crb", name: "Kubernetes ClusterRoleBinding", aliases: ["clusterrolebinding", "crb", "rbac"], legacyName: "clusterrolebinding" },
  { file: "resources/rb", name: "Kubernetes RoleBinding", aliases: ["rolebinding", "rb", "rbac"], legacyName: "rolebinding" },
  { file: "resources/sa", name: "Kubernetes ServiceAccount", aliases: ["serviceaccount", "service account", "sa"], legacyName: "serviceaccount" },
  { file: "resources/pv", name: "Kubernetes Persistent Volume", aliases: ["persistent volume", "pv", "storage"], legacyName: "pv" },
  { file: "resources/pvc", name: "Kubernetes Persistent Volume Claim", aliases: ["persistent volume claim", "pvc", "storage"], legacyName: "pvc" },
  { file: "resources/vol", name: "Kubernetes Volume", aliases: ["volume", "storage"], legacyName: "volume" },
  { file: "resources/user", name: "Kubernetes User", aliases: ["user"], legacyName: "user" },
  { file: "resources/c-role", name: "Kubernetes ClusterRole", aliases: ["cluster role", "rbac"] },
  { file: "resources/role", name: "Kubernetes Role", aliases: ["role", "rbac"] },
  { file: "resources/ds", name: "Kubernetes DaemonSet", aliases: ["daemonset", "daemon set", "ds"] },
  { file: "resources/sts", name: "Kubernetes StatefulSet", aliases: ["statefulset", "stateful set", "sts"] },
  { file: "resources/ep", name: "Kubernetes Endpoints", aliases: ["endpoints", "ep"] },
  { file: "resources/group", name: "Kubernetes Group", aliases: ["group"] },
  { file: "resources/limits", name: "Kubernetes LimitRange", aliases: ["limit range", "limits"] },
  { file: "resources/netpol", name: "Kubernetes NetworkPolicy", aliases: ["network policy", "netpol"] },
  { file: "resources/psp", name: "Kubernetes PodSecurityPolicy (deprecated)", aliases: ["pod security policy", "psp"] },
  { file: "resources/quota", name: "Kubernetes ResourceQuota", aliases: ["resource quota", "quota"] },
  { file: "resources/sc", name: "Kubernetes StorageClass", aliases: ["storage class", "sc"] },
  { file: "resources/vpa", name: "Kubernetes Vertical Pod Autoscaler", aliases: ["vpa", "autoscaling", "autoscaler"] },
  { file: "infrastructure/ca", name: "Kubernetes Certificate Authority", aliases: ["certificate authority", "ca"] },
  { file: "infrastructure/control-plane", name: "Kubernetes Control Plane", aliases: ["control plane", "master"] },
  { file: "infrastructure/etcd", name: "Kubernetes etcd", aliases: ["etcd", "datastore"] },
  { file: "infrastructure/node", name: "Kubernetes Node", aliases: ["node", "worker"] },
  { file: "control-plane/api", name: "Kubernetes API Server", aliases: ["api server", "api", "kube-apiserver"] },
  { file: "control-plane/c-c-m", name: "Kubernetes Cloud Controller Manager", aliases: ["cloud controller manager", "ccm"] },
  { file: "control-plane/c-m", name: "Kubernetes Controller Manager", aliases: ["controller manager", "kube-controller-manager"] },
  { file: "control-plane/k-proxy", name: "Kubernetes Proxy", aliases: ["kube-proxy", "proxy"] },
  { file: "control-plane/kubelet", name: "Kubernetes Kubelet", aliases: ["kubelet"] },
  { file: "control-plane/sched", name: "Kubernetes Scheduler", aliases: ["scheduler", "kube-scheduler"] },
];

export const kubernetesIcons = definitions.map((icon) => {
  const svg = svgFiles[`./assets/kubernetes/${icon.file}.svg`];
  if (!svg) throw new Error(`Missing Kubernetes icon: ${icon.file}`);
  return { ...icon, svg };
});

export function findKubernetesIcon(sourceName: string) {
  return kubernetesIcons.find((icon) => icon.legacyName === sourceName.toLowerCase());
}
