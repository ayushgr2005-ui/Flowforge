# FlowForge — Distributed Workflow & DAG Execution Engine

FlowForge is a distributed backend systems platform that executes dependency graphs (DAGs) of jobs with asynchronous Kafka workers, durable transactional outbox publishing, Redis token locks, exponential retry/DLQ routing, crash recovery, Prometheus observability, and a full **React + Vite Product Website & Interactive DAG Control Plane**.

## Architecture

```mermaid
flowchart LR
    UI[React + Vite DAG Studio] --> API[Spring Boot 3 REST API]
    API --> DAG[Kahn's DAG Validator]
    API --> PG[(PostgreSQL 15)]
    API --> Outbox[Transactional Outbox]
    Outbox --> Kafka[(Apache Kafka)]
    Kafka --> Worker[Worker Consumer]
    Worker --> Redis[(Redis Token Lock)]
    Worker --> PG
    Worker --> Coordinator[Execution Coordinator]
    Coordinator --> Outbox
    Worker --> Metrics[Micrometer / Prometheus]
```

### Core Engineering Highlights
- **Java 17 + Spring Boot 3** REST API, scheduler, and Kafka worker engine.
- **React 19 + Vite 6 Product Website & DAG Control Plane (`frontend/`)**:
  - **Editorial Landing Site (`/`)** with live animated 4-node ETL DAG preview, reliability pipeline explorer, architecture blueprint, and API reference.
  - **Interactive DAG Studio**: Auto-layered SVG topological DAG graph (Kahn's layout), live status transitions (`BLOCKED → READY → RUNNING → SUCCESS / RETRYING / DEAD_LETTER`), node inspector, workflow/job/dependency builder, and one-click cycle-guard rejection demo.
  - **Outbox & DLQ Inspector**: Real-time table of `workflow-job-execution` & `workflow-job-dlq` outbox events with `availableAt` retry timestamps and JSON payloads.
  - **Executions & Prometheus Console**: Pipeline run history and live `/actuator/prometheus` scrape telemetry.
  - **Dual Mode**: Connects automatically to the live Spring Boot API when running, and seamlessly runs an in-browser simulator when exploring without Docker.
- **DAG Validation (`DagValidationService`)**: Kahn's topological sort rejects cycles, self-loops, duplicates, and cross-workflow edges on both dependency creation and workflow trigger.
- **Transactional Outbox (`OutboxPublisherService`)**: Atomically persists workflow state changes and Kafka event intents in PostgreSQL with `PESSIMISTIC_WRITE` row locking and `availableAt` scheduling.
- **Dual-Layer Idempotency**: Redis token-based worker locks paired with authoritative PostgreSQL `READY → RUNNING` claim transitions matching retry attempt numbers.
- **Exponential Retry + DLQ + Crash Recovery**: Transactional retries persisted in PostgreSQL, exhausted jobs routed to `workflow-job-dlq`, and stale `RUNNING` jobs swept by `HeartbeatSweeperService`.
- **Observability**: Spring Actuator health checks, Micrometer + Prometheus registry (`micrometer-registry-prometheus`), and OpenAPI Swagger UI.

## Quick Start

### 1. Start the Full Backend Stack (Docker)
```bash
docker compose up --build -d
docker compose ps
```
- Legacy static dashboard: http://localhost:8081/
- Health: http://localhost:8081/actuator/health
- Prometheus metrics: http://localhost:8081/actuator/prometheus
- Swagger UI: http://localhost:8081/swagger-ui/index.html

### 2. Start the Product Website & DAG Control Plane (`frontend/`)
```bash
cd frontend
npm install
npm run dev
```
*(Or double-click `START_FRONTEND.cmd` on Windows.)* Open **http://localhost:5173** — it proxies `/api` and `/actuator` to `http://localhost:8081` automatically, or switches to Interactive Simulator mode if Docker isn't running.

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/workflows` | List workflows |
| `POST` | `/api/workflows` | Create workflow (`{"name":"..."}`) |
| `GET` | `/api/workflows/{id}/jobs` | List jobs in a workflow |
| `GET` | `/api/workflows/{id}/dependencies` | List DAG dependency edges |
| `POST` | `/api/jobs` | Create a job (`LOG`, `COMPUTE`, `TRANSFORM`, `HTTP_DISPATCH`) |
| `DELETE` | `/api/jobs/{jobId}` | Delete a job and its connected edges |
| `POST` | `/api/dependencies` | Add dependency edge (validated acyclic immediately) |
| `DELETE` | `/api/dependencies/{id}` | Remove dependency edge |
| `POST` | `/api/executions/trigger/{workflowId}` | Validate DAG & trigger async execution |
| `GET` | `/api/executions` | List recent workflow runs (up to 50) |
| `GET` | `/api/executions/{executionId}/status` | Inspect per-job execution states & retries |
| `GET` | `/api/outbox` | Inspect recent outbox & DLQ events |
| `GET` | `/api/dashboard/summary` | Aggregated KPI counts |
| `GET` | `/actuator/health` | Service health check |
| `GET` | `/actuator/prometheus` | Prometheus metrics scrape endpoint |

## Engineering Trade-offs & Notes
- Delivery semantics are **at-least-once**; consumers remain idempotent via DB claim transitions.
- Retry timing lives in PostgreSQL outbox rows (`availableAt`), so Redis restarts cannot drop scheduled retries.
- Sample task handlers simulate latency and transient 504 faults safely rather than executing arbitrary user code.
- Production hardening roadmap: auth/RBAC, Flyway migrations, Testcontainers integration tests, and structured tracing.
