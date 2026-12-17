#!/usr/bin/env bash
# Sets up the cluster that extra computers join (D90). Run once on the Hangar server:
#   sudo hangar-cluster
# Installs k3s on the server's private Tailscale address, gives Hangar a key that can only manage
# nodes and queued jobs, and writes it beside hangar.yml. Safe to run again.
# Undo with: sudo k3s-uninstall.sh
set -euo pipefail

K3S_VERSION="${HANGAR_K3S_VERSION:-v1.37.3+k3s1}"
HANGAR_DIR="${HANGAR_DIR:-/opt/hangar}"

die() { echo "✗ $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "Run it with sudo: sudo hangar-cluster"
[ -d "$HANGAR_DIR/config" ] || die "Hangar is not installed here."
IP="$(tailscale ip -4 2>/dev/null | head -1)" || true
[ -n "$IP" ] || die "Tailscale is not connected. Extra computers reach the server over it."

if ! command -v k3s >/dev/null 2>&1; then
  echo "Installing k3s $K3S_VERSION…"
  # No Traefik or load balancer of its own: ports 80 and 443 stay Hangar's.
  curl -fsSL https://get.k3s.io | INSTALL_K3S_VERSION="$K3S_VERSION" sh -s - server \
    --disable=traefik --disable=servicelb \
    --node-ip="$IP" --advertise-address="$IP" --flannel-iface=tailscale0 \
    --tls-san="$IP" --write-kubeconfig-mode=600
fi

# Computers join with a key of their own. Without one, k3s hands them the server's key, which
# controls the whole cluster. The k3s service alone restarts for it; no container of Docker's does.
CONFIG=/etc/rancher/k3s/config.yaml
if ! grep -qs '^agent-token:' "$CONFIG"; then
  install -d -m 0755 /etc/rancher/k3s
  touch "$CONFIG" && chmod 600 "$CONFIG"
  printf 'agent-token: "%s"\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" >>"$CONFIG"
  # Until now this was a link to the server's own key; only the link goes.
  AGENT_KEY=/var/lib/rancher/k3s/server/agent-token
  if [ -L "$AGENT_KEY" ]; then rm "$AGENT_KEY"; fi
  systemctl restart k3s
fi

# Only the Tailscale address answers (D96): the cluster's API, the kubelet and kube-proxy's health
# check. Clusters set up before this listened on every network; running this again moves them, and
# puts the old settings back if the cluster does not come up on the new address.
if ! grep -qs '^bind-address:' "$CONFIG"; then
  if grep -qs '^kubelet-arg:\|^kube-proxy-arg:' "$CONFIG"; then
    echo "! $CONFIG already sets kubelet-arg or kube-proxy-arg, so the ports were left as they are."
  else
    echo "Moving the cluster's ports to $IP…"
    cp -p "$CONFIG" "$CONFIG.before-bind"
    printf 'bind-address: "%s"\nkubelet-arg:\n  - "address=%s"\nkube-proxy-arg:\n  - "healthz-bind-address=%s:10256"\n' \
      "$IP" "$IP" "$IP" >>"$CONFIG"
    systemctl restart k3s
    BACK=""
    for _ in $(seq 1 60); do k3s kubectl get nodes >/dev/null 2>&1 && BACK=1 && break; sleep 3; done
    if [ -z "$BACK" ]; then
      mv "$CONFIG.before-bind" "$CONFIG"
      systemctl restart k3s
      die "The cluster did not come back on $IP, so its old settings are back. Nothing else changed."
    fi
    rm -f "$CONFIG.before-bind"
  fi
fi

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active'; then
  # By interface, not by address: anyone could claim an address.
  ufw allow in on cni0 comment 'k3s pods here' >/dev/null
  ufw allow in on flannel.1 comment 'k3s pods on other computers' >/dev/null
  ufw delete allow from 10.42.0.0/16 to any >/dev/null 2>&1 || true
  ufw delete allow from 10.43.0.0/16 to any >/dev/null 2>&1 || true
  ufw route allow from 10.42.0.0/16 comment 'k3s pods out' >/dev/null
  # Hangar's own container reaches the cluster's API from a Docker network.
  # It still needs Hangar's key.
  ufw allow from 172.16.0.0/12 to any port 6443 proto tcp comment 'Hangar to k3s' >/dev/null
fi

echo "Waiting for the cluster…"
for _ in $(seq 1 60); do k3s kubectl get nodes >/dev/null 2>&1 && break; sleep 3; done

k3s kubectl apply -f - <<'YAML' >/dev/null
apiVersion: v1
kind: Namespace
metadata: { name: hangar-jobs }
---
apiVersion: v1
kind: ServiceAccount
metadata: { name: hangar-core, namespace: hangar-jobs }
---
apiVersion: v1
kind: Secret
metadata:
  name: hangar-core-token
  namespace: hangar-jobs
  annotations: { kubernetes.io/service-account.name: hangar-core }
type: kubernetes.io/service-account-token
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: hangar-nodes }
rules:
  - { apiGroups: [''], resources: [nodes], verbs: [get, list, patch, delete] }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: hangar-nodes }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: hangar-nodes }
subjects: [{ kind: ServiceAccount, name: hangar-core, namespace: hangar-jobs }]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: { name: hangar-queue, namespace: hangar-jobs }
rules:
  - { apiGroups: [batch], resources: [jobs], verbs: [get, list, create, delete] }
  - { apiGroups: [''], resources: [pods, pods/log], verbs: [get, list] }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata: { name: hangar-queue, namespace: hangar-jobs }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: Role, name: hangar-queue }
subjects: [{ kind: ServiceAccount, name: hangar-core, namespace: hangar-jobs }]
---
# Jobs reach the internet and nothing private: not the home network, the tailnet or other apps.
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: internet-only, namespace: hangar-jobs }
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
  egress:
    - to: [{ namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: kube-system } } }]
      ports: [{ protocol: UDP, port: 53 }, { protocol: TCP, port: 53 }]
    - to:
        - ipBlock:
            cidr: 0.0.0.0/0
            except: [10.0.0.0/8, 100.64.0.0/10, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16]
---
# What Hangar never asks for, the cluster never gives, whoever holds Hangar's key.
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicy
metadata: { name: hangar-jobs-confined }
spec:
  failurePolicy: Fail
  matchConstraints:
    resourceRules:
      - { apiGroups: [''], apiVersions: [v1], operations: [CREATE, UPDATE], resources: [pods] }
  validations:
    - expression: >-
        !(has(object.spec.hostNetwork) && object.spec.hostNetwork) &&
        !(has(object.spec.hostPID) && object.spec.hostPID) &&
        !(has(object.spec.hostIPC) && object.spec.hostIPC)
      message: A job may not use the computer's own network or processes.
    - expression: >-
        !has(object.spec.initContainers) && object.spec.containers.all(c,
        !(has(c.securityContext) && has(c.securityContext.privileged) && c.securityContext.privileged))
      message: A job may not be privileged.
    - expression: >-
        !has(object.spec.volumes) || object.spec.volumes.all(v, !has(v.hostPath) ||
        (v.hostPath.path.startsWith('/var/lib/hangar-jobs/') && !v.hostPath.path.contains('..')))
      message: A job may only use its own folder.
---
apiVersion: admissionregistration.k8s.io/v1
kind: ValidatingAdmissionPolicyBinding
metadata: { name: hangar-jobs-confined }
spec:
  policyName: hangar-jobs-confined
  validationActions: [Deny]
  matchResources:
    namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: hangar-jobs } }
YAML

for _ in $(seq 1 20); do
  TOKEN="$(k3s kubectl -n hangar-jobs get secret hangar-core-token -o jsonpath='{.data.token}' | base64 -d)"
  [ -n "$TOKEN" ] && break
  sleep 1
done
[ -n "$TOKEN" ] || die "The cluster did not make Hangar's key. Run this again."

install -d -m 0700 "$HANGAR_DIR/config/cluster"
umask 077
# The version that runs, not the one this script would install: others must not be newer than it.
RUNNING="$(k3s --version | awk 'NR==1 {print $3}')"
HANGAR_TOKEN="$TOKEN" python3 - "$HANGAR_DIR/config/cluster/connection.json" "https://$IP:6443" "${RUNNING:-$K3S_VERSION}" <<'PY'
import json, os, sys
path, server, version = sys.argv[1:]
token = os.environ['HANGAR_TOKEN']
with open('/var/lib/rancher/k3s/server/tls/server-ca.crt') as ca, \
     open('/var/lib/rancher/k3s/server/agent-token') as join, \
     open('/var/lib/rancher/k3s/server/token') as own:
    key, main = join.read().strip(), own.read().strip()
    if not key or key.split(':')[-1] == main.split(':')[-1]:
        sys.exit("The key for other computers is still the server's own. Nothing was written.")
    data = {'server': server, 'token': token, 'ca': ca.read(),
            'joinToken': key, 'version': version}
with open(path, 'w') as out:
    json.dump(data, out)
PY
echo "✓ The cluster is ready. In Hangar: Settings → System → Modules → Computers, then Add a computer."
