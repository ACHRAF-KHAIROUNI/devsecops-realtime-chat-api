# Infrastructure as Code (IaC) avec Ansible — `devsecops-realtime-chat-api`

Ce dossier automatise de façon **100 % idempotente** le provisionnement système, la sécurisation réseau (UFW + WireGuard), le déploiement applicatif HTTPS (**Docker Compose v2 + Caddy Let's Encrypt**) et la supervision complète (**Node Exporter + Prometheus + Grafana auto-provisionné**) sur nos deux serveurs Ubuntu Azure.

---

## Architecture déployée

```mermaid
flowchart LR
    User["Client HTTPS (Navigateur / Socket.io)"] -->|443/tcp & 80/tcp| Caddy["Caddy (Reverse Proxy + Let's Encrypt)"]
    Caddy -->|app_net :5001| App["devsecops-realtime-chat-api (Node.js)"]
    Prom["Prometheus (interne)"] -->|monitoring_net :9091/metrics| App
    Prom -->|monitoring_net :9100/metrics| NodeExp["Node Exporter (métriques VPS)"]
    Grafana["Grafana (127.0.0.1:3000 ou 10.8.0.1:3000)"] -->|monitoring_net :9090| Prom
    Admin["Admin (Tunnel SSH ou VPN WireGuard 51820/udp)"] -.->|Accès privé uniquement| Grafana
```

---

## Arborescence et rôle détaillé de chaque fichier

```text
ansible/
├── ansible.cfg                          # Configuration globale d'Ansible
├── inventory.ini                        # Liste des serveurs cibles (vps-spain, vps-india)
├── requirements.yml                     # Dépendances Ansible Galaxy (collections)
├── deploy.yml                           # Playbook principal idempotent
├── group_vars/
│   ├── all.yml                          # Variables non sensibles partagées par les serveurs
│   └── vault.yml.example                # Modèle de coffre chiffré pour les secrets (hors Git)
├── templates/                           # Modèles Jinja2 rendus dynamiquement sur chaque VPS
│   ├── docker-compose.yml.j2            # Stack Docker (App, Caddy, Prometheus, Grafana, Node Exporter)
│   ├── prometheus.yml.j2                # Configuration de scraping Prometheus
│   ├── grafana-datasource.yml.j2        # Provisioning automatique de la source Prometheus
│   ├── grafana-dashboards.yml.j2        # Provisioning automatique des dashboards JSON
│   ├── wg0-server.conf.j2               # Configuration serveur WireGuard (/etc/wireguard/wg0.conf)
│   └── wg0-client.conf.example          # Exemple de profil client WireGuard (PC / mobile)
├── files/
│   └── dashboards/                      # Dashboards Grafana pré-construits (dossier "Supervision")
│       ├── server-overview.json         # Dashboard 1 : Supervision système du serveur VPS
│       └── app-overview.json            # Dashboard 2 : Supervision applicative Node.js/Express/Socket.io
└── README.md                            # Cette documentation
```

### Détail fichier par fichier

| Fichier | Rôle exact |
| :--- | :--- |
| **`ansible.cfg`** | Configure le comportement par défaut d'Ansible : fichier d'inventaire (`inventory.ini`), élévation de privilèges `sudo` (`become = True`), détection automatique de Python 3 (`auto_silent`) et désactivation des fichiers `.retry`. |
| **`inventory.ini`** | Déclare le groupe `[app_servers]` contenant les deux VMs Azure (`vps-spain` et `vps-india`), leur domaine DNS, leur utilisateur SSH, le chemin local de leur clé privée `.pem`, et les surcharges spécifiques à chaque VM (ex. `create_swap=true` sur `vps-spain` 1 Go RAM vs limites mémoire plus élevées sur `vps-india` 4 Go RAM). |
| **`requirements.yml`** | Liste les collections externes nécessaires à Ansible Galaxy — ici `community.general`, qui fournit le module `community.general.ufw` pour piloter le pare-feu UFW de manière idempotente. |
| **`deploy.yml`** | **Playbook principal** orchestrant tout le déploiement en 6 étapes idempotentes :<br>1. **Vérifications (`pre_tasks`)** : charge `vault.yml` s'il existe, vérifie que le mot de passe Grafana est fort (`no_log: true`) et valide la cohérence WireGuard.<br>2. **Swap** : crée et active un fichier `/swapfile` de 2 Go (uniquement si `create_swap: true`, utile sur la VM 1 Go RAM).<br>3. **Prérequis & Docker** : installe `ca-certificates`, `curl`, `gnupg`, `git`, `ufw`, `wireguard`, ajoute le dépôt officiel Docker et installe Docker Engine + Docker Compose v2 (`docker` service `enabled`).<br>4. **Pare-feu UFW** : autorise SSH (`22/tcp`) *en premier*, WireGuard (`51820/udp`), HTTP (`80/tcp`) et HTTPS (`443/tcp`), autorise Grafana (`3000/tcp`) uniquement sur `wg0` si WireGuard est actif, et bloque tout le reste (`policy: deny`).<br>5. **WireGuard (optionnel)** : déploie `/etc/wireguard/wg0.conf` (`chmod 0600`, `no_log: true`) et active `wg-quick@wg0` si `wireguard_enabled: true`.<br>6. **Application & Supervision** : clone/met à jour le dépôt dans `/opt/devsecops-realtime-chat-api`, sécurise `.env` (`0600`), déploie les configs Prometheus/Grafana/Docker Compose, démarre la stack et vérifie que `/health` répond `200 OK`. |
| **`group_vars/all.yml`** | Centralise toutes les variables **non sensibles** : URL/branche du dépôt GitHub, répertoire `/opt/devsecops-realtime-chat-api`, ports (`80`, `5001`, `3000`, `51820`), activation HTTPS (`enable_https_port: true`), rétention Prometheus (`7d` / `512MB`), interface d'écoute Grafana (`127.0.0.1` ou `10.8.0.1`) et limites RAM par défaut. |
| **`group_vars/vault.yml.example`** | Modèle documenté à copier vers `group_vars/vault.yml` puis à chiffrer avec `ansible-vault encrypt`. Contient les noms des variables secrètes (`vault_grafana_admin_password`, `wireguard_server_private_key`, `wireguard_client_public_key`). Le vrai `vault.yml` est ignoré par `.gitignore` pour ne **jamais** fuiter sur GitHub. |
| **`templates/docker-compose.yml.j2`** | Template Jinja2 générant `/opt/devsecops-realtime-chat-api/docker-compose.prod.yml` sur chaque VM. Déploie 5 conteneurs durcis (`restart: unless-stopped`, `no-new-privileges:true`, `cap_drop: [ALL]`, limites RAM) répartis sur deux réseaux isolés : `app_net` (Caddy ↔ API) et `monitoring_net` (API `:9091` + Node Exporter `:9100` → Prometheus `:9090` → Grafana `:3000`). |
| **`templates/prometheus.yml.j2`** | Template Jinja2 générant `monitoring/prometheus.yml` sur le serveur. Configure Prometheus pour collecter toutes les 15 secondes les métriques de 3 cibles internes : `prometheus` (`localhost:9090`), `node-exporter` (`node-exporter:9100`) et l'API (`devsecops-realtime-chat-api:9091`), étiquetées avec le domaine de la VM (`instance: "{{ app_domain }}"`). |
| **`templates/grafana-datasource.yml.j2`** | Fichier de provisioning Grafana monté en lecture seule (`/etc/grafana/provisioning/datasources/prometheus.yml`). Déclare automatiquement la source de données **Prometheus** (`http://prometheus:9090`, UID fixe `prometheus`) au démarrage de Grafana. |
| **`templates/grafana-dashboards.yml.j2`** | Fichier de provisioning Grafana (`/etc/grafana/provisioning/dashboards/dashboards.yml`). Indique à Grafana de charger automatiquement tous les dashboards JSON présents dans `/var/lib/grafana/dashboards` et de les ranger dans le dossier **Supervision**. |
| **`files/dashboards/server-overview.json`** | **Dashboard Grafana n°1 — Serveur VPS (`Serveur VPS — Supervision Système`)** : affiche statut `UP/DOWN`, uptime, CPU %, RAM %, espace disque `/`, Load Average, RAM & Swap utilisés, trafic réseau RX/TX et disque libre (métriques `node-exporter`). |
| **`files/dashboards/app-overview.json`** | **Dashboard Grafana n°2 — Application (`Application — devsecops-realtime-chat-api`)** : affiche statut API, nombre de clients Socket.io connectés en temps réel, requêtes HTTP totales, erreurs 5xx, uptime Node.js, débit req/s par code HTTP, latence p50/p95, mémoire RSS/Heap et Event Loop Lag (métriques exposées en interne par `src/lib/metrics.ts` sur `:9091/metrics`). |
| **`templates/wg0-server.conf.j2`** | Template Jinja2 de configuration du serveur VPN WireGuard (`/etc/wireguard/wg0.conf`, IP `10.8.0.1/24`, port `51820/udp`). Injecte les clés depuis Ansible Vault sans aucune clé en clair dans Git. |
| **`templates/wg0-client.conf.example`** | Modèle de configuration client WireGuard (`10.8.0.2/32`, split-tunnel sur `10.8.0.0/24`) à remplir localement sur le poste administrateur pour accéder à Grafana via `http://10.8.0.1:3000`. |

---

## Inventaire des serveurs déployés

| Hôte Ansible | Domaine HTTPS | Ressources VM | Utilisateur SSH | Clé SSH (hors Git) | Swap | Limites RAM conteneurs |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `vps-spain` | `https://vps-spain.khairouni.info` | Azure 2 vCPU / 1 Go RAM | `azureuser` | `~/.ssh/VM_key.pem` | 2 Go auto | App `384M`, Prom `256M`, Grafana `256M`, NodeExp `64M`, Caddy `64M` |
| `vps-india` | `https://vps-india.khairouni.info` | Azure 4 Go RAM | `science4elegant` | `~/.ssh/indiaVMforte_key.pem` | Non | App `1024M`, Prom `512M`, Grafana `512M`, NodeExp `128M`, Caddy `64M` |

## Emplacement des fichiers sur chaque VPS

```text
/opt/devsecops-realtime-chat-api/
├── src/                      # Code source TypeScript cloné depuis GitHub
├── public/dist/              # Assets frontend servis par Express
├── Dockerfile                # Image de production 3 stages durcie
├── docker-compose.prod.yml   # Stack générée par Ansible (app + Caddy + supervision)
├── .env                      # Variables applicatives (root:root, chmod 600, hors Git)
├── .env.monitoring           # Identifiants Grafana (root:root, chmod 600, hors Git)
└── monitoring/
    ├── prometheus.yml        # Configuration de scraping Prometheus
    └── grafana/
        ├── provisioning/     # Datasource Prometheus + provider de dashboards
        └── dashboards/       # server-overview.json & app-overview.json
```

---

## Guide d'utilisation pas-à-pas (WSL Ubuntu / Linux / macOS)

### 1. Prérequis & clés SSH
```bash
sudo apt update && sudo apt install -y ansible
cd ansible
ansible-galaxy collection install -r requirements.yml

# Copier les clés SSH Windows vers ~/.ssh/ (requis sous WSL pour chmod 600)
mkdir -p ~/.ssh
cp /mnt/c/Users/achra/Documents/VM_key/VM_key.pem ~/.ssh/VM_key.pem
cp /mnt/c/Users/achra/Documents/VM_key/IndiaVMforte_key.pem ~/.ssh/indiaVMforte_key.pem
chmod 600 ~/.ssh/VM_key.pem ~/.ssh/indiaVMforte_key.pem
```

### 2. Préparer les secrets (hors Git)
- **Premier déploiement sur un nouveau serveur** : copier votre `.env` local vers `/tmp/.env` sur la VM (le playbook le déplacera automatiquement vers `/opt/devsecops-realtime-chat-api/.env` en `chmod 600` après le `git clone`) :
  ```bash
  scp -i ~/.ssh/VM_key.pem ../.env azureuser@vps-spain.khairouni.info:/tmp/.env
  scp -i ~/.ssh/indiaVMforte_key.pem ../.env science4elegant@vps-india.khairouni.info:/tmp/.env
  ```
- **Coffre Ansible Vault** (recommandé) :
  ```bash
  cp group_vars/vault.yml.example group_vars/vault.yml
  nano group_vars/vault.yml
  ansible-vault encrypt group_vars/vault.yml
  ```

### 3. Vérifier et déployer
> **Note WSL** : lorsque le projet est dans `/mnt/c/...` (répertoire *world-writable*), préfixez vos commandes avec `ANSIBLE_CONFIG=./ansible.cfg`.

```bash
# Vérifier la syntaxe et la connectivité SSH
ANSIBLE_CONFIG=./ansible.cfg ansible-playbook --syntax-check deploy.yml
ANSIBLE_CONFIG=./ansible.cfg ansible app_servers -m ping

# Déployer sur les DEUX serveurs simultanément :
ANSIBLE_CONFIG=./ansible.cfg ansible-playbook deploy.yml --ask-vault-pass

# Ou cibler un seul serveur :
ANSIBLE_CONFIG=./ansible.cfg ansible-playbook deploy.yml --limit vps-india --ask-vault-pass
ANSIBLE_CONFIG=./ansible.cfg ansible-playbook deploy.yml --limit vps-spain --ask-vault-pass
```

### 4. Vérifications post-déploiement
```bash
# État des conteneurs Docker
ssh -i ~/.ssh/indiaVMforte_key.pem science4elegant@vps-india.khairouni.info "sudo docker compose -f /opt/devsecops-realtime-chat-api/docker-compose.prod.yml ps"
ssh -i ~/.ssh/VM_key.pem azureuser@vps-spain.khairouni.info "sudo docker compose -f /opt/devsecops-realtime-chat-api/docker-compose.prod.yml ps"

# Pare-feu UFW (seuls 22/tcp, 80/tcp, 443/tcp et 51820/udp autorisés)
ssh -i ~/.ssh/indiaVMforte_key.pem science4elegant@vps-india.khairouni.info "sudo ufw status verbose"

# Santé HTTPS publique (certificats Let's Encrypt gérés par Caddy)
curl -i https://vps-india.khairouni.info/health
curl -i https://vps-spain.khairouni.info/health
```

### 5. Accéder aux 2 dashboards Grafana (en privé)
- **Option A — Tunnel SSH (par défaut sur `127.0.0.1:3000`) :**
  ```powershell
  # Pour vps-india (4 Go RAM) :
  ssh -i C:\Users\achra\Documents\VM_key\IndiaVMforte_key.pem -N -L 3000:127.0.0.1:3000 science4elegant@vps-india.khairouni.info

  # Pour vps-spain (1 Go RAM) :
  ssh -i C:\Users\achra\Documents\VM_key\VM_key.pem -N -L 3000:127.0.0.1:3000 azureuser@vps-spain.khairouni.info
  ```
  Puis ouvrir **http://localhost:3000** → **Dashboards → Supervision** (`Serveur VPS — Supervision Système` et `Application — devsecops-realtime-chat-api`).

- **Option B — VPN WireGuard (`10.8.0.1:3000`) :**
  1. Générez vos clés (`wg genkey | tee private.key | wg pubkey > public.key`) pour le serveur et votre PC.
  2. Placez `wireguard_server_private_key` et `wireguard_client_public_key` dans `ansible-vault edit group_vars/vault.yml`.
  3. Passez `wireguard_enabled: true` et `grafana_bind_ip: "10.8.0.1"` dans `group_vars/all.yml`.
  4. Relancez `ANSIBLE_CONFIG=./ansible.cfg ansible-playbook deploy.yml --ask-vault-pass`.
  5. Activez votre profil client (basé sur `templates/wg0-client.conf.example`) et ouvrez **http://10.8.0.1:3000**.
