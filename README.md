# DevSecOps Realtime Chat API

Backend temps réel (Node.js, Express, TypeScript, Socket.io, MongoDB, Cloudinary, Hugging Face AI) conteneurisé et sécurisé par un pipeline CI/CD DevSecOps.

## Configuration

1. Copier le fichier d'exemple des variables d'environnement :
   ```bash
   cp .env.example .env
   ```
2. Remplir les valeurs dans `.env` (`MONGODB_URI`, `JWT_SECRET`, `ENCRYPTION_SECRET`, `CLOUDINARY_*`, `HF_API_KEYS`, `EMAIL_*`, `CORS_ORIGINS`, etc.).

## Déploiement avec Docker Compose

### Build & lancement local ou sur serveur (VPS / Cloud)
```bash
docker compose up -d --build
```

### Déploiement depuis l'image signée sur GHCR
```bash
export IMAGE_NAME=ghcr.io/<votre-user>/devsecops-realtime-chat-api:latest
docker compose pull
docker compose up -d --no-build
```

### Vérification
```bash
docker compose ps
curl http://localhost/health
```

### Arrêt
```bash
docker compose down
```

## Développement local (sans Docker)
```bash
npm install
npm run dev
```

## Pipeline DevSecOps (GitHub Actions)
Le workflow `.github/workflows/devsecops.yml` exécute automatiquement à chaque push / PR :
1. **Secrets Scan** (Gitleaks)
2. **SAST** (Semgrep — `p/ci` & `p/owasp-top-ten`)
3. **SCA & IaC** (Trivy FS, Trivy Config, Hadolint)
4. **Container Supply Chain** (Docker build, Trivy Image, SBOM CycloneDX via Syft, push GHCR, signature & attestation Keyless OIDC via Cosign)
5. **DAST** (OWASP ZAP Baseline sur le conteneur durci)
