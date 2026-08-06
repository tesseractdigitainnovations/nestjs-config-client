# NestJS Config Client

An easy-to-use NestJS configuration client module that fetches, validates, and caches remote configurations from the centralized `nestjs-config-server`. It supports automatic periodic refreshes, client-traceability headers, and secure connection protocols.

---

## 🔒 Why Use Kubernetes ServiceAccounts for Authentication?

In traditional deployments, microservices must authenticate with configuration servers using static passwords, API keys, or certificates. Managing, rotating, and securing these credentials across dozens of services introduces operational overhead and security risks (such as secret leakage in git repositories).

Inside Kubernetes, we can completely eliminate static secrets using **Kubernetes ServiceAccounts**.
1. **Cryptographic Identity**: Every Pod in Kubernetes is bound to a `ServiceAccount` and receives a cryptographically signed JSON Web Token (JWT) representing its identity.
2. **Passwordless Auth**: By projecting this token into the container, the client can use it as a Bearer credential (`Authorization: Bearer <token>`).
3. **Control Plane Verification**: The Config Server verifies this token dynamically against the Kubernetes API (`TokenReview`), securely verifying the Namespace and ServiceAccount name of the calling Pod without requiring any hardcoded secrets.

---

## 🛠️ Step-by-Step Configuration Guide

To deploy your client application in a secure Kubernetes environment, follow these steps:

### Step 1: Create a ServiceAccount for Your Application
Each client service should run under its own dedicated ServiceAccount to ensure proper least-privilege boundary separations.

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: auth-service # Match the CONFIG_APP_NAME of your microservice
  namespace: apps
```

### Step 2: Configure the Client Deployment (Token Projection)
To security-harden your pod, use **ServiceAccount Token Projection** (Kubernetes 1.20+). This mounts a short-lived token restricted to the `config-service` audience, rotated automatically by the Kubernetes Kubelet.

Apply this configuration to your client service's Deployment template:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: auth-service
  namespace: apps
spec:
  template:
    spec:
      serviceAccountName: auth-service # Binds the pod to your service account
      containers:
        - name: app
          image: my-app:latest
          env:
            # Config Server Connection
            - name: CONFIG_SERVER_URL
              value: "http://nestjs-config-server.infra.service:3333"
            - name: CONFIG_APP_NAME
              value: "auth-service" # Expected to match the ServiceAccount name
            - name: CONFIG_PROFILE
              value: "production"
            
            # Auth Mode
            - name: CONFIG_AUTH_MODE
              value: "service-account"
            - name: CONFIG_AUTH_TOKEN_PATH
              value: "/var/run/secrets/config-server/token" # Point to the projected token path
          volumeMounts:
            - name: config-server-token
              mountPath: /var/run/secrets/config-server
              readOnly: true
      volumes:
        - name: config-server-token
          projected:
            sources:
              - serviceAccountToken:
                  path: token
                  expirationSeconds: 3600 # Auto-rotated hourly
                  audience: config-service # Target audience must match the server expectations
```

---

## 📊 Client Configuration Reference

The client parses and validates local environment variables on startup.

| Variable | Description | Default | Required |
|---|---|---|---|
| `CONFIG_SERVER_URL` | Config Server base endpoint (e.g., `http://config-server:3333`) | (none) | **Yes** |
| `CONFIG_APP_NAME` | Name of your application (used for fetching and anti-spoofing) | (none) | **Yes** |
| `CONFIG_PROFILE` | Target config profile (e.g. `dev`, `staging`, `production`) | (none) | **Yes** |
| `CONFIG_REFRESH_INTERVAL` | Periodic fetch refresh interval in milliseconds (`0` to disable) | `0` | No |
| `CONFIG_AUTH_MODE` | Auth mechanism (`basic`, `service-account`, `anonymous`) | `anonymous` | No |
| `CONFIG_SERVER_USERNAME` | Username for basic auth mode (fallback: `CONFIG_SERVER_USER`) | (none) | Only for `basic` |
| `CONFIG_SERVER_PASSWORD` | Password for basic auth mode (fallback: `CONFIG_SERVER_PASS`) | (none) | Only for `basic` |
| `CONFIG_AUTH_TOKEN_PATH` | Path to read the projected Bearer token | `/var/run/secrets/...` | Only `service-account` |

---

## 💻 Code Integration

The `nestjs-config-client` provides a standard module you can import in your NestJS application.

### Step 1: Import AppModule
Import `AppModule` into your root `AppModule` or bootstrap configuration:

```typescript
import { Module } from '@nestjs/common';
import { AppModule as ConfigClientModule } from 'nestjs-config-client';

@Module({
  imports: [
    ConfigClientModule, // Initializes config-client and fetches configs on startup
  ],
})
export class AppModule {}
```

### Step 2: Inject and Use `ConfigClientService`
Inject the `ConfigClientService` into your controllers or services to read properties on-demand:

```typescript
import { Injectable } from '@nestjs/common';
import { ConfigClientService } from 'nestjs-config-client';

@Injectable()
export class MyService {
  constructor(private readonly config: ConfigClientService) {}

  getDatabaseUrl(): string {
    // Retrieves config value, allowing default fallback values
    return this.config.get('DATABASE_URL', 'postgres://localhost:5432/default');
  }
}
```

## License

MIT
