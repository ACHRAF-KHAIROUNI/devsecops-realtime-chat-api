# Déploiement IaC avec Ansible — `devsecops-realtime-chat-api`

Ce dossier automatise de façon **idempotente** le déploiement complet de `devsecops-realtime-chat-api`, du reverse proxy HTTPS **Caddy** (certificats Let's Encrypt automatiques) et de la stack de supervision légère (**Node Exporter + Prometheus + Grafana**) sur nos deux VMs Ubuntu Azure.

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
    └── prometheus.yml        # Configuration de scraping Prometheus
```

## Architecture & Ports

| Service | Port conteneur | Exposition hôte | Accès |
| :--- | :--- | :--- | :--- |
| `caddy` | `80`, `443` | `0.0.0.0:80`, `0.0.0.0:443` | Public HTTPS auto (Let's Encrypt) → proxy vers `devsecops-realtime-chat-api:5001` |
| `devsecops-realtime-chat-api` | `5001` | Réseau Docker interne (`app_net`) | Via Caddy (`https://vps-*.khairouni.info/health`) |
| `grafana` | `3000` | `127.0.0.1:3000` *(ou `10.8.0.1:3000`)* | **Privé uniquement** (Tunnel SSH ou WireGuard) |
| `prometheus` | `9090` | Aucun port public | Réseau Docker interne uniquement (`monitoring_net`) |
| `node-exporter` | `9100` | Aucun port public | Réseau Docker interne uniquement (`monitoring_net`) |
| `wireguard` | — | `51820/udp` | VPN privé (`10.8.0.0/24`) |

> **Pare-feu UFW** : seuls `22/tcp` (SSH), `80/tcp` (HTTP/ACME), `443/tcp` (HTTPS) et `51820/udp` (WireGuard) sont ouverts sur Internet. Les ports `3000`, `9090` et `9100` sont bloqués depuis Internet.
> **Redémarrage automatique** : le service systemd `docker` est `enabled` et tous les conteneurs utilisent `restart: unless-stopped`.

---

## Prérequis sur votre machine (WSL Ubuntu / Linux / macOS)

```bash
# 1. Installer Ansible (exemple Ubuntu / WSL)
sudo apt update && sudo apt install -y ansible

# 2. Installer la collection community.general (pour le module UFW)
cd ansible
ansible-galaxy collection install -r requirements.yml

# 3. Copier vos clés SSH Windows dans ~/.ssh/ (obligatoire sous WSL pour chmod 600)
mkdir -p ~/.ssh
cp /mnt/c/Users/achra/Documents/VM_key/VM_key.pem ~/.ssh/VM_key.pem
cp /mnt/c/Users/achra/Documents/VM_key/indiaVMforte_key.pem ~/.ssh/indiaVMforte_key.pem
chmod 600 ~/.ssh/VM_key.pem ~/.ssh/indiaVMforte_key.pem
```

Testez la connexion SSH sur les deux VMs :
```bash
ssh -i ~/.ssh/VM_key.pem azureuser@vps-spain.khairouni.info
ssh -i ~/.ssh/indiaVMforte_key.pem science4elegant@vps-india.khairouni.info
```

---

## Étape 1 — Préparer les secrets (HORS Git)

### A. Copier le fichier `.env` de l'application sur chaque serveur
Le fichier `.env` ne doit **jamais** être dans Git. Envoyez-le une seule fois sur chaque VM :
```bash
# Sur vps-spain (1 Go RAM)
ssh -i ~/.ssh/VM_key.pem azureuser@vps-spain.khairouni.info "sudo mkdir -p /opt/devsecops-realtime-chat-api"
scp -i ~/.ssh/VM_key.pem ../.env azureuser@vps-spain.khairouni.info:/tmp/.env
ssh -i ~/.ssh/VM_key.pem azureuser@vps-spain.khairouni.info "sudo mv /tmp/.env /opt/devsecops-realtime-chat-api/.env && sudo chmod 600 /opt/devsecops-realtime-chat-api/.env"

# Sur vps-india (4 Go RAM)
ssh -i ~/.ssh/indiaVMforte_key.pem science4elegant@vps-india.khairouni.info "sudo mkdir -p /opt/devsecops-realtime-chat-api"
scp -i ~/.ssh/indiaVMforte_key.pem ../.env science4elegant@vps-india.khairouni.info:/tmp/.env
ssh -i ~/.ssh/indiaVMforte_key.pem science4elegant@vps-india.khairouni.info "sudo mv /tmp/.env /opt/devsecops-realtime-chat-api/.env && sudo chmod 600 /opt/devsecops-realtime-chat-api/.env"
```

### B. Créer le coffre Ansible Vault pour Grafana (et WireGuard)
```bash
cd ansible
cp group_vars/vault.yml.example group_vars/vault.yml
# Éditez group_vars/vault.yml et mettez un mot de passe fort pour vault_grafana_admin_password
nano group_vars/vault.yml

# Chiffrez le fichier avec Ansible Vault
ansible-vault encrypt group_vars/vault.yml
```
*(Alternative rapide sans fichier Vault : passer `-e "vault_grafana_admin_password=MonSuperMotDePasse!"` en ligne de commande.)*

---

## Étape 2 — Vérifier la syntaxe et tester la connexion

```bash
cd ansible

# 1. Vérifier la syntaxe du playbook
ansible-playbook --syntax-check deploy.yml

# 2. Tester la connexion SSH Ansible (doit répondre "pong")
ansible app_servers -m ping
```

---

## Étape 3 — Lancer le déploiement

```bash
cd ansible

# Déployer sur les DEUX serveurs en même temps (vps-spain + vps-india) :
ansible-playbook deploy.yml --ask-vault-pass

# Ou cibler un seul serveur :
ansible-playbook deploy.yml --limit vps-india --ask-vault-pass
ansible-playbook deploy.yml --limit vps-spain --ask-vault-pass
```
*(Si vous n'utilisez pas de fichier Vault, ajoutez `-e "vault_grafana_admin_password=VotreMotDePasseFort"` à la place de `--ask-vault-pass`.)*

Le playbook est **idempotent** : vous pouvez le relancer autant de fois que nécessaire pour mettre à jour l'application ou la configuration.

---

## Étape 4 — Vérifier le déploiement sur les serveurs

```bash
# État des conteneurs Docker
ssh -i ~/.ssh/indiaVMforte_key.pem science4elegant@vps-india.khairouni.info "docker compose -f /opt/devsecops-realtime-chat-api/docker-compose.prod.yml ps"
ssh -i ~/.ssh/VM_key.pem azureuser@vps-spain.khairouni.info "docker compose -f /opt/devsecops-realtime-chat-api/docker-compose.prod.yml ps"

# Vérifier le pare-feu UFW
ssh -i ~/.ssh/indiaVMforte_key.pem science4elegant@vps-india.khairouni.info "sudo ufw status verbose"

# Vérifier l'API en HTTPS depuis Internet
curl -i https://vps-india.khairouni.info/health
curl -i https://vps-spain.khairouni.info/health
```

---

## Étape 5 — Accéder à Grafana en privé

### Option A — Tunnel SSH (le plus simple, actif par défaut sur `127.0.0.1:3000`)
Depuis votre PC (choisissez le serveur voulu) :
```bash
# Pour vps-india (4 Go RAM) :
ssh -i ~/.ssh/indiaVMforte_key.pem -N -L 3000:127.0.0.1:3000 science4elegant@vps-india.khairouni.info

# Pour vps-spain (1 Go RAM) :
ssh -i ~/.ssh/VM_key.pem -N -L 3000:127.0.0.1:3000 azureuser@vps-spain.khairouni.info
```
Puis ouvrez dans votre navigateur : **http://localhost:3000**
- Identifiant : `admin`
- Mot de passe : celui défini dans `vault_grafana_admin_password`
- Dans Grafana : *Connections → Data sources → Add data source → Prometheus* → URL : `http://prometheus:9090` → **Save & Test** (puis importez le dashboard Node Exporter ID **`1860`**).

### Option B — Accès privé via WireGuard (`10.8.0.1:3000`)
1. Générez une paire de clés pour le serveur et une pour votre PC (ne les commitez jamais) :
   ```bash
   wg genkey | tee server_private.key | wg pubkey > server_public.key
   wg genkey | tee client_private.key | wg pubkey > client_public.key
   ```
2. Ouvrez votre coffre Vault (`ansible-vault edit group_vars/vault.yml`) et renseignez :
   - `wireguard_server_private_key`: contenu de `server_private.key`
   - `wireguard_client_public_key`: contenu de `client_public.key`
3. Dans `group_vars/all.yml`, passez :
   ```yaml
   wireguard_enabled: true
   grafana_bind_ip: "10.8.0.1"
   ```
4. Relancez `ansible-playbook deploy.yml --ask-vault-pass`.
5. Sur votre PC, importez une copie de `templates/wg0-client.conf.example` remplie avec `client_private.key` et `server_public.key` dans l'application WireGuard, activez le tunnel, puis ouvrez : **http://10.8.0.1:3000**.

---

## Activer HTTPS (Let's Encrypt avec Caddy) plus tard
1. Décommentez le service `caddy` et les volumes `caddy_data`/`caddy_config` dans `templates/docker-compose.yml.j2`.
2. Retirez la section `ports:` du service `devsecops-realtime-chat-api` dans `templates/docker-compose.yml.j2`.
3. Passez `enable_https_port: true` dans `group_vars/all.yml` et ouvrez le port `443/tcp` dans le NSG Azure.
4. Relancez `ansible-playbook deploy.yml --ask-vault-pass`.
