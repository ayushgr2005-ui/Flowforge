import React, { useEffect, useState } from 'react';
import DagCanvas from './DagCanvas';
import {
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconCpu,
  IconDatabase,
  IconLayers,
  IconLogo,
  IconPlay,
  IconShield,
} from './Icons';

const HERO_JOBS = [
  { id: 1, name: 'A: Data Ingestion Engine', type: 'LOG' },
  { id: 2, name: 'B: Feature Compute', type: 'COMPUTE' },
  { id: 3, name: 'C: Token Normalizer', type: 'TRANSFORM' },
  { id: 4, name: 'D: External Sync Dispatch', type: 'HTTP_DISPATCH' },
];

const HERO_DEPS = [
  { id: 1, jobId: 2, dependsOnJobId: 1 },
  { id: 2, jobId: 3, dependsOnJobId: 1 },
  { id: 3, jobId: 4, dependsOnJobId: 2 },
  { id: 4, jobId: 4, dependsOnJobId: 3 },
];

const STAGES = [
  {
    step: '01',
    title: "Kahn's DAG Validation",
    detail: 'Topological sort rejects cyclic graphs, self-loops, duplicates, and cross-workflow edges before any execution row is created.',
    code: 'DagValidationService.java',
  },
  {
    step: '02',
    title: 'Transactional Outbox',
    detail: 'Workflow state transitions and Kafka publish intents commit atomically in PostgreSQL with pessimistic row locking and availableAt timestamps.',
    code: 'OutboxPublisherService.java',
  },
  {
    step: '03',
    title: 'Kafka + Redis Token Lock',
    detail: 'At-least-once Kafka worker consumption guarded by Redis token locks and authoritative DB READY → RUNNING claim checks.',
    code: 'JobWorkerConsumer.java',
  },
  {
    step: '04',
    title: 'Retry / DLQ & Sweeper',
    detail: 'Exponential backoff retry scheduling lives in PostgreSQL outbox rows; exhausted jobs route to DLQ and stale RUNNING jobs are recovered automatically.',
    code: 'JobFailureService.java',
  },
];

const API_ROWS = [
  ['GET', '/api/workflows', 'List registered DAG workflows'],
  ['POST', '/api/workflows', 'Create a new workflow definition'],
  ['GET', '/api/workflows/{id}/jobs', 'Inspect all job nodes in a workflow'],
  ['GET', '/api/workflows/{id}/dependencies', 'Fetch directed edges for DAG rendering'],
  ['POST', '/api/dependencies', 'Add edge with immediate cycle validation'],
  ['POST', '/api/executions/trigger/{id}', 'Validate DAG & launch async execution'],
  ['GET', '/api/executions/{id}/status', 'Poll per-job state, retries & output'],
  ['GET', '/api/outbox', 'Inspect pending, published & DLQ outbox rows'],
  ['GET', '/actuator/prometheus', 'Micrometer metrics scrape endpoint'],
];

export default function LandingPage({ onLaunch, backendHealthy }) {
  const [heroStates, setHeroStates] = useState({
    1: { status: 'SUCCESS' },
    2: { status: 'RUNNING' },
    3: { status: 'SUCCESS' },
    4: { status: 'BLOCKED' },
  });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const frames = [
      { 1: { status: 'RUNNING' }, 2: { status: 'BLOCKED' }, 3: { status: 'BLOCKED' }, 4: { status: 'BLOCKED' } },
      { 1: { status: 'SUCCESS' }, 2: { status: 'RUNNING' }, 3: { status: 'RUNNING' }, 4: { status: 'BLOCKED' } },
      { 1: { status: 'SUCCESS' }, 2: { status: 'RUNNING' }, 3: { status: 'SUCCESS' }, 4: { status: 'BLOCKED' } },
      { 1: { status: 'SUCCESS' }, 2: { status: 'SUCCESS' }, 3: { status: 'SUCCESS' }, 4: { status: 'RUNNING' } },
      { 1: { status: 'SUCCESS' }, 2: { status: 'SUCCESS' }, 3: { status: 'SUCCESS' }, 4: { status: 'SUCCESS' } },
    ];
    let i = 0;
    const timer = setInterval(() => {
      i = (i + 1) % frames.length;
      setHeroStates(frames[i]);
    }, 1800);
    return () => clearInterval(timer);
  }, []);

  const copyQuickstart = () => {
    navigator.clipboard?.writeText('docker compose up --build -d');
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="landing">
      <header className="nav">
        <div className="nav-inner">
          <div className="brand">
            <span className="brand-mark"><IconLogo size={20} /></span>
            <span>FlowForge</span>
            <span className="brand-pill">Java 17 · Spring Boot 3</span>
          </div>

          <nav className="nav-links">
            <a href="#guarantees">Guarantees</a>
            <a href="#architecture">Architecture</a>
            <a href="#api">API</a>
            <a href="https://github.com/ayushgr2005-ui/FlowForge" target="_blank" rel="noreferrer">GitHub</a>
          </nav>

          <button className="btn btn-primary" onClick={() => onLaunch('studio')}>
            <span>Launch Console</span>
            <IconArrowRight size={14} />
          </button>
        </div>
      </header>

      <section className="hero">
        <div className="hero-grid">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className={`dot ${backendHealthy ? 'dot-green' : 'dot-cyan'}`} />
              {backendHealthy ? 'Live Spring Boot Backend Connected' : 'Distributed DAG Engine · Interactive Control Plane'}
            </div>
            <h1>
              Fault-tolerant workflow orchestration for <span>modern backends.</span>
            </h1>
            <p className="hero-sub">
              FlowForge executes dependency graphs (DAGs) across asynchronous Kafka workers with
              PostgreSQL transactional outbox delivery, Redis token locking, exponential retry
              backoff, dead-letter queues, and Micrometer observability.
            </p>
            <div className="hero-actions">
              <button className="btn btn-primary btn-lg" onClick={() => onLaunch('studio')}>
                <IconPlay size={15} />
                <span>Open DAG Studio</span>
              </button>
              <button className="btn btn-secondary btn-lg" onClick={() => onLaunch('outbox')}>
                <span>Inspect Outbox & DLQ</span>
              </button>
            </div>
            <div className="hero-stats">
              <div>
                <strong>O(V + E)</strong>
                <span>Kahn&apos;s Cycle Check</span>
              </div>
              <div>
                <strong>At-Least-Once</strong>
                <span>Outbox + Idempotent Claim</span>
              </div>
              <div>
                <strong>3× Backoff</strong>
                <span>Retry → Dead-Letter Queue</span>
              </div>
            </div>
          </div>

          <div className="hero-visual card">
            <div className="card-head">
              <div>
                <div className="mini-label">LIVE TOPOLOGY PREVIEW</div>
                <div className="card-title">Distributed ETL &amp; ML Pipeline</div>
              </div>
              <span className="status-chip chip-cyan">KAFKA · PARALLEL FAN-OUT</span>
            </div>
            <DagCanvas jobs={HERO_JOBS} dependencies={HERO_DEPS} jobStates={heroStates} compact />
            <div className="preview-legend">
              <span><i style={{ background: '#34d399' }} /> SUCCESS</span>
              <span><i style={{ background: '#22d3ee' }} /> RUNNING</span>
              <span><i style={{ background: '#94a3b8' }} /> BLOCKED</span>
              <span><i style={{ background: '#fb7185' }} /> DLQ</span>
            </div>
          </div>
        </div>
      </section>

      <section id="guarantees" className="section">
        <div className="section-head">
          <div className="mini-label">RELIABILITY PIPELINE</div>
          <h2>Four layers of execution safety</h2>
          <p>Every stage addresses a concrete distributed-systems failure mode without hiding trade-offs.</p>
        </div>
        <div className="stages-grid">
          {STAGES.map((stage) => (
            <div key={stage.step} className="card stage-card">
              <div className="stage-num">{stage.step}</div>
              <h3>{stage.title}</h3>
              <p>{stage.detail}</p>
              <code>{stage.code}</code>
            </div>
          ))}
        </div>
      </section>

      <section id="architecture" className="section">
        <div className="arch-card card">
          <div>
            <div className="mini-label">SYSTEM BLUEPRINT</div>
            <h2>Built like a real control plane</h2>
            <p className="muted">
              Dual-layer idempotency pairs fast Redis token locks with authoritative PostgreSQL
              row locks (<code>READY → RUNNING</code>). Retry timing is persisted inside outbox rows
              so Redis restarts never drop delayed retries.
            </p>
            <div className="feature-pills">
              <span><IconDatabase size={14} /> PostgreSQL 15 + JPA</span>
              <span><IconLayers size={14} /> Apache Kafka + Zookeeper</span>
              <span><IconShield size={14} /> Redis 7 Token Locks</span>
              <span><IconCpu size={14} /> Actuator + Prometheus</span>
            </div>
          </div>
          <div className="arch-flow">
            <div className="arch-node">Client / DAG Studio <span>REST API</span></div>
            <div className="arch-arrow">↓</div>
            <div className="arch-row">
              <div className="arch-node">PostgreSQL <span>State + Outbox</span></div>
              <div className="arch-node">Kahn&apos;s Check <span>Zero Cycles</span></div>
            </div>
            <div className="arch-arrow">↓ PESSIMISTIC_WRITE poll</div>
            <div className="arch-node accent">Apache Kafka <span>workflow-job-execution &amp; -dlq</span></div>
            <div className="arch-arrow">↓</div>
            <div className="arch-row">
              <div className="arch-node">Worker Pool <span>Redis Lock + Claim</span></div>
              <div className="arch-node">Sweeper <span>Crash Recovery</span></div>
            </div>
          </div>
        </div>
      </section>

      <section id="api" className="section">
        <div className="two-col">
          <div className="card">
            <div className="card-head">
              <div>
                <div className="mini-label">REST API SURFACE</div>
                <div className="card-title">Control Plane Endpoints</div>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Method</th>
                    <th>Endpoint</th>
                    <th>Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  {API_ROWS.map(([method, path, desc]) => (
                    <tr key={`${method}-${path}`}>
                      <td><span className={`method method-${method.toLowerCase()}`}>{method}</span></td>
                      <td><code>{path}</code></td>
                      <td className="muted">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card quickstart-card">
            <div className="mini-label">ONE-COMMAND STACK</div>
            <h3>Run locally with Docker</h3>
            <p className="muted">Spins up PostgreSQL, Redis, Zookeeper, Kafka, and the Spring Boot engine on port 8081.</p>
            <div className="code-box">
              <code>docker compose up --build -d</code>
              <button className="icon-btn" onClick={copyQuickstart} title="Copy command">
                {copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
              </button>
            </div>
            <ul className="check-list">
              <li><IconCheck size={14} /> Dashboard &amp; API: <code>localhost:8081</code></li>
              <li><IconCheck size={14} /> Prometheus Metrics: <code>/actuator/prometheus</code></li>
              <li><IconCheck size={14} /> OpenAPI Swagger UI: <code>/swagger-ui/index.html</code></li>
              <li><IconCheck size={14} /> Unit Tests &amp; CI: GitHub Actions Maven workflow</li>
            </ul>
            <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => onLaunch('studio')}>
              <span>Try Interactive Simulator</span>
              <IconArrowRight size={14} />
            </button>
          </div>
        </div>
      </section>

      <footer className="footer">
        <span>FlowForge · Distributed Workflow &amp; Job Execution Engine by Ayush Kumar</span>
        <div className="footer-links">
          <a href="https://github.com/ayushgr2005-ui/FlowForge" target="_blank" rel="noreferrer">GitHub Repository</a>
          <button className="link-btn" onClick={() => onLaunch('overview')}>Control Plane</button>
        </div>
      </footer>
    </div>
  );
}
