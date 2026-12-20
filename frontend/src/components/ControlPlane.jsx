import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DagCanvas from './DagCanvas';
import { api } from '../lib/api';
import { createSeedState, validateAndSortDag } from '../lib/dagEngine';
import {
  IconAlert,
  IconCheck,
  IconLogo,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconTrash,
} from './Icons';

const STATUS_BADGE = {
  COMPLETED: 'chip-green',
  SUCCESS: 'chip-green',
  RUNNING: 'chip-cyan',
  READY: 'chip-amber',
  BLOCKED: 'chip-muted',
  PENDING: 'chip-muted',
  FAILED: 'chip-red',
  DEAD_LETTER: 'chip-red',
  TRIGGERED: 'chip-cyan',
};

const formatTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

export default function ControlPlane({ initialTab = 'overview', onBackHome, onBackendStatus }) {
  const [tab, setTab] = useState(initialTab);
  const [mode, setMode] = useState('checking'); // 'live' | 'sim' | 'checking'
  const [simState, setSimState] = useState(() => createSeedState());

  // Live API state
  const [liveWorkflows, setLiveWorkflows] = useState([]);
  const [liveJobs, setLiveJobs] = useState([]);
  const [liveDeps, setLiveDeps] = useState([]);
  const [liveExecutions, setLiveExecutions] = useState([]);
  const [liveJobExecs, setLiveJobExecs] = useState([]);
  const [liveOutbox, setLiveOutbox] = useState([]);
  const [liveSummary, setLiveSummary] = useState(null);
  const [prometheusText, setPrometheusText] = useState('');

  // Shared UI state
  const [selectedWorkflowId, setSelectedWorkflowId] = useState(1);
  const [activeExecutionId, setActiveExecutionId] = useState(101);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [banner, setBanner] = useState(null); // { type, text }
  const [isRunning, setIsRunning] = useState(false);
  const [outboxFilter, setOutboxFilter] = useState('all');

  // Builder form state
  const [newWorkflowName, setNewWorkflowName] = useState('');
  const [newJobName, setNewJobName] = useState('');
  const [newJobType, setNewJobType] = useState('COMPUTE');
  const [newJobPayload, setNewJobPayload] = useState('');
  const [depParentId, setDepParentId] = useState('');
  const [depChildId, setDepChildId] = useState('');

  const timersRef = useRef([]);
  const clearTimers = () => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  };
  useEffect(() => () => clearTimers(), []);

  const showBanner = (type, text) => {
    setBanner({ type, text });
  };

  const refreshLiveWorkflow = useCallback(async (wfId) => {
    if (!wfId) return;
    const [jobs, deps] = await Promise.all([api.listJobs(wfId), api.listDependencies(wfId)]);
    setLiveJobs(jobs || []);
    setLiveDeps(deps || []);
  }, []);

  const refreshLiveGlobal = useCallback(async (wfId) => {
    const [workflows, executions, outbox, summary] = await Promise.all([
      api.listWorkflows(),
      api.listExecutions(),
      api.listOutbox(),
      api.getSummary(),
    ]);
    setLiveWorkflows(workflows || []);
    setLiveExecutions(executions || []);
    setLiveOutbox(outbox || []);
    setLiveSummary(summary || null);

    const targetWfId = wfId || (workflows?.[0]?.id ?? null);
    if (targetWfId) {
      setSelectedWorkflowId(targetWfId);
      await refreshLiveWorkflow(targetWfId);
    }

    try {
      const prom = await api.getPrometheus();
      if (typeof prom === 'string') setPrometheusText(prom);
    } catch {
      // Optional scrape endpoint
    }
  }, [refreshLiveWorkflow]);

  const probeBackend = useCallback(async () => {
    setMode('checking');
    try {
      await api.checkHealth();
      setMode('live');
      onBackendStatus?.(true);
      await refreshLiveGlobal();
      showBanner('success', 'Connected to live Spring Boot FlowForge backend.');
    } catch {
      setMode('sim');
      onBackendStatus?.(false);
    }
  }, [onBackendStatus, refreshLiveGlobal]);

  useEffect(() => {
    probeBackend();
  }, [probeBackend]);

  // Poll live execution status when running
  useEffect(() => {
    if (mode !== 'live' || !activeExecutionId) return;
    let active = true;
    const poll = async () => {
      try {
        const rows = await api.getExecutionStatus(activeExecutionId);
        if (!active) return;
        setLiveJobExecs(rows || []);
        const running = (rows || []).some((r) => r.status === 'READY' || r.status === 'RUNNING' || r.status === 'BLOCKED');
        setIsRunning(running);
        if (!running) {
          refreshLiveGlobal(selectedWorkflowId).catch(() => {});
        }
      } catch {
        // Ignore transient poll error
      }
    };
    poll();
    const id = setInterval(poll, 1200);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [mode, activeExecutionId, refreshLiveGlobal, selectedWorkflowId]);

  const workflows = mode === 'live' ? liveWorkflows : simState.workflows;
  const currentJobs = useMemo(
    () => (mode === 'live' ? liveJobs : simState.jobs.filter((j) => j.workflowId === Number(selectedWorkflowId))),
    [mode, liveJobs, simState.jobs, selectedWorkflowId]
  );
  const currentJobIds = useMemo(() => new Set(currentJobs.map((j) => j.id)), [currentJobs]);
  const currentDeps = useMemo(
    () =>
      mode === 'live'
        ? liveDeps
        : simState.dependencies.filter((d) => currentJobIds.has(d.jobId) && currentJobIds.has(d.dependsOnJobId)),
    [mode, liveDeps, simState.dependencies, currentJobIds]
  );
  const executions = mode === 'live' ? liveExecutions : simState.executions;
  const outboxEvents = mode === 'live' ? liveOutbox : simState.outbox;

  const activeJobExecList = useMemo(() => {
    if (mode === 'live') return liveJobExecs;
    return simState.jobExecutionsByRun[activeExecutionId] || [];
  }, [mode, liveJobExecs, simState.jobExecutionsByRun, activeExecutionId]);

  const jobStatesMap = useMemo(() => {
    const m = {};
    for (const row of activeJobExecList) m[row.jobId] = row;
    return m;
  }, [activeJobExecList]);

  const selectedJob = currentJobs.find((j) => j.id === selectedJobId) || currentJobs[0] || null;
  const selectedJobExec = selectedJob ? jobStatesMap[selectedJob.id] : null;

  const summary = useMemo(() => {
    if (mode === 'live' && liveSummary) return liveSummary;
    return {
      workflows: simState.workflows.length,
      jobs: simState.jobs.length,
      executions: simState.executions.length,
      completedJobs: simState.metrics.completed,
      runningJobs: activeJobExecList.filter((j) => j.status === 'RUNNING').length,
      failedJobs: simState.metrics.failed,
      dlqJobs: simState.metrics.dlq,
      pendingOutbox: simState.outbox.filter((o) => !o.processed).length,
      dlqOutboxEvents: simState.outbox.filter((o) => o.topic.toLowerCase().includes('dlq')).length,
    };
  }, [mode, liveSummary, simState, activeJobExecList]);

  const avgDurationMs = useMemo(() => {
    const arr = simState.metrics.durationsMs;
    if (!arr.length) return 0;
    return Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
  }, [simState.metrics.durationsMs]);

  const handleSelectWorkflow = async (wfId) => {
    const numId = Number(wfId);
    setSelectedWorkflowId(numId);
    setSelectedJobId(null);
    if (mode === 'live') {
      try {
        await refreshLiveWorkflow(numId);
      } catch (err) {
        showBanner('error', err.message);
      }
    } else {
      const latestForWf = simState.executions.find((e) => e.workflowId === numId);
      setActiveExecutionId(latestForWf ? latestForWf.id : null);
    }
  };

  // Interactive Simulator mirroring ExecutionCoordinator + OutboxPublisher + JobWorkerConsumer
  const runSimulation = (injectFailure = false) => {
    if (isRunning) return;
    if (!currentJobs.length) {
      showBanner('error', 'Workflow has no jobs. Add at least one job before triggering.');
      return;
    }

    let sorted;
    try {
      sorted = validateAndSortDag(currentJobs, currentDeps);
    } catch (err) {
      showBanner('error', err.message);
      return;
    }

    clearTimers();
    setIsRunning(true);
    setTab('studio');
    const runId = Math.max(101, ...simState.executions.map((e) => e.id)) + 1;
    const nowIso = new Date().toISOString();

    const parentsMap = new Map();
    const childrenMap = new Map();
    currentJobs.forEach((j) => {
      parentsMap.set(j.id, []);
      childrenMap.set(j.id, []);
    });
    currentDeps.forEach((d) => {
      parentsMap.get(d.jobId)?.push(d.dependsOnJobId);
      childrenMap.get(d.dependsOnJobId)?.push(d.jobId);
    });

    const initialJobExecs = currentJobs.map((j) => ({
      id: Date.now() + j.id,
      executionId: runId,
      jobId: j.id,
      status: parentsMap.get(j.id).length === 0 ? 'READY' : 'BLOCKED',
      retryCount: 0,
      maxRetries: 3,
      outputData: null,
      lastHeartbeat: nowIso,
      startedAt: null,
      completedAt: null,
    }));

    setSimState((prev) => ({
      ...prev,
      executions: [{ id: runId, workflowId: Number(selectedWorkflowId), status: 'RUNNING', startedAt: nowIso, endedAt: null }, ...prev.executions],
      jobExecutionsByRun: { ...prev.jobExecutionsByRun, [runId]: initialJobExecs },
    }));
    setActiveExecutionId(runId);
    showBanner(
      'info',
      injectFailure
        ? `Run #${runId} triggered with simulated HTTP 504 transient fault & exponential retry.`
        : `Run #${runId} validated via Kahn's Algorithm and dispatched to outbox.`
    );

    const execStatus = new Map(initialJobExecs.map((e) => [e.jobId, { ...e }]));
    const jobById = new Map(currentJobs.map((j) => [j.id, j]));
    let outboxSeq = Math.max(20, ...simState.outbox.map((o) => o.id)) + 1;
    let failedOnce = false;

    const pushOutbox = (jobId, topic, payloadObj, processed = false, delayMs = 0) => {
      const eventId = outboxSeq++;
      const createdAt = new Date().toISOString();
      const availableAt = new Date(Date.now() + delayMs).toISOString();
      const row = {
        id: eventId,
        aggregateType: 'JOB_EXECUTION',
        aggregateId: `${runId}:${jobId}`,
        topic,
        payload: JSON.stringify(payloadObj),
        processed,
        createdAt,
        availableAt,
      };
      setSimState((prev) => ({ ...prev, outbox: [row, ...prev.outbox].slice(0, 80) }));
      if (!processed) {
        const t = setTimeout(() => {
          setSimState((prev) => ({
            ...prev,
            outbox: prev.outbox.map((o) => (o.id === eventId ? { ...o, processed: true } : o)),
          }));
        }, Math.max(350, delayMs));
        timersRef.current.push(t);
      }
    };

    const syncExec = (jobId, patch) => {
      const next = { ...execStatus.get(jobId), ...patch, lastHeartbeat: new Date().toISOString() };
      execStatus.set(jobId, next);
      setSimState((prev) => ({
        ...prev,
        jobExecutionsByRun: {
          ...prev.jobExecutionsByRun,
          [runId]: Array.from(execStatus.values()),
        },
      }));
    };

    const finishRunIfDone = () => {
      const vals = Array.from(execStatus.values());
      const anyDead = vals.some((v) => v.status === 'DEAD_LETTER');
      const allDone = vals.every((v) => v.status === 'SUCCESS' || v.status === 'DEAD_LETTER');
      if (anyDead || allDone) {
        const finalStatus = anyDead ? 'FAILED' : 'COMPLETED';
        setSimState((prev) => ({
          ...prev,
          executions: prev.executions.map((e) =>
            e.id === runId ? { ...e, status: finalStatus, endedAt: new Date().toISOString() } : e
          ),
        }));
        setIsRunning(false);
        showBanner(
          anyDead ? 'error' : 'success',
          `Run #${runId} finished with status ${finalStatus}.`
        );
      }
    };

    const dispatchJob = (jobId, attempt = 0, inputContext = 'INIT_SEED_DATA') => {
      pushOutbox(jobId, 'workflow-job-execution', { executionId: runId, jobId, retryAttempt: attempt, inputContext }, false, attempt > 0 ? 700 : 250);

      const startTimer = setTimeout(() => {
        const job = jobById.get(jobId);
        syncExec(jobId, { status: 'RUNNING', retryCount: attempt, startedAt: new Date().toISOString() });

        const workMs = job.type === 'COMPUTE' ? 1200 : job.type === 'HTTP_DISPATCH' ? 850 : 650;
        const doneTimer = setTimeout(() => {
          const shouldFail = injectFailure && job.type === 'HTTP_DISPATCH' && !failedOnce;
          if (shouldFail) {
            failedOnce = true;
            syncExec(jobId, { status: 'FAILED', retryCount: attempt + 1, outputData: '504 Gateway Timeout (scheduled exponential retry)' });
            setSimState((prev) => ({ ...prev, metrics: { ...prev.metrics, failed: prev.metrics.failed + 1 } }));
            showBanner('info', `Job "${job.name}" hit 504 Timeout. Transactional retry #${attempt + 1} queued in PostgreSQL outbox.`);
            const retryTimer = setTimeout(() => dispatchJob(jobId, attempt + 1, inputContext), 950);
            timersRef.current.push(retryTimer);
            return;
          }

          let output;
          if (job.type === 'LOG') output = `LOGGED(${job.name})`;
          else if (job.type === 'COMPUTE') output = `COMPUTE_SHA256(${Math.abs(job.name.length * 19381 + runId * 97)})`;
          else if (job.type === 'TRANSFORM') output = `TRANSFORMED(${inputContext.slice(0, 28).toLowerCase()})`;
          else output = 'HTTP_200_DISPATCHED';

          syncExec(jobId, { status: 'SUCCESS', outputData: output, completedAt: new Date().toISOString() });
          setSimState((prev) => ({
            ...prev,
            metrics: {
              ...prev.metrics,
              completed: prev.metrics.completed + 1,
              durationsMs: [...prev.metrics.durationsMs.slice(-19), workMs],
            },
          }));

          const children = childrenMap.get(jobId) || [];
          children.forEach((childId) => {
            const parents = parentsMap.get(childId) || [];
            const allParentsOk = parents.every((p) => execStatus.get(p)?.status === 'SUCCESS');
            if (allParentsOk && execStatus.get(childId)?.status === 'BLOCKED') {
              const context = parents.map((p) => execStatus.get(p)?.outputData || '').join(' | ');
              syncExec(childId, { status: 'READY' });
              dispatchJob(childId, 0, context);
            }
          });
          finishRunIfDone();
        }, workMs);
        timersRef.current.push(doneTimer);
      }, attempt > 0 ? 750 : 350);
      timersRef.current.push(startTimer);
    };

    const roots = sorted.order.filter((id) => parentsMap.get(id).length === 0);
    roots.forEach((id) => dispatchJob(id, 0, 'INIT_SEED_DATA'));
  };

  const handleTrigger = async (injectFailure = false) => {
    if (mode === 'live') {
      try {
        const res = await api.triggerWorkflow(selectedWorkflowId);
        setActiveExecutionId(res.executionId);
        setIsRunning(true);
        setTab('studio');
        showBanner('success', `Live execution #${res.executionId} triggered on Kafka.`);
      } catch (err) {
        showBanner('error', err.message);
      }
      return;
    }
    runSimulation(injectFailure);
  };

  const handleCycleTest = () => {
    if (currentJobs.length < 2) {
      showBanner('error', 'Need at least 2 jobs in the workflow to test cycle detection.');
      return;
    }
    try {
      const sorted = validateAndSortDag(currentJobs, currentDeps);
      const rootId = sorted.order[0];
      const leafId = sorted.order[sorted.order.length - 1];
      const badDep = { id: -1, jobId: rootId, dependsOnJobId: leafId };
      validateAndSortDag(currentJobs, [...currentDeps, badDep]);
    } catch (err) {
      showBanner('error', `Cycle Guard Passed! Rejected edge (leaf → root): ${err.message}`);
    }
  };

  const handleCreateWorkflow = async (e) => {
    e.preventDefault();
    if (!newWorkflowName.trim()) return;
    if (mode === 'live') {
      try {
        const wf = await api.createWorkflow(newWorkflowName.trim());
        await refreshLiveGlobal(wf.id);
        setNewWorkflowName('');
        showBanner('success', `Created workflow "${wf.name}".`);
      } catch (err) {
        showBanner('error', err.message);
      }
      return;
    }
    const id = Math.max(0, ...simState.workflows.map((w) => w.id)) + 1;
    const wf = { id, name: newWorkflowName.trim(), createdAt: new Date().toISOString() };
    setSimState((prev) => ({ ...prev, workflows: [...prev.workflows, wf] }));
    setSelectedWorkflowId(id);
    setActiveExecutionId(null);
    setNewWorkflowName('');
    showBanner('success', `Created workflow "${wf.name}".`);
  };

  const handleCreateJob = async (e) => {
    e.preventDefault();
    if (!newJobName.trim()) return;
    const payload = {
      workflowId: Number(selectedWorkflowId),
      name: newJobName.trim(),
      type: newJobType,
      payload: newJobPayload.trim() || 'DEFAULT_PAYLOAD',
    };
    if (mode === 'live') {
      try {
        await api.createJob(payload);
        await refreshLiveWorkflow(selectedWorkflowId);
        setNewJobName('');
        setNewJobPayload('');
        showBanner('success', `Added job "${payload.name}".`);
      } catch (err) {
        showBanner('error', err.message);
      }
      return;
    }
    const id = Math.max(0, ...simState.jobs.map((j) => j.id)) + 1;
    setSimState((prev) => ({ ...prev, jobs: [...prev.jobs, { id, ...payload }] }));
    setNewJobName('');
    setNewJobPayload('');
    showBanner('success', `Added job "${payload.name}".`);
  };

  const handleDeleteJob = async (jobId) => {
    if (mode === 'live') {
      try {
        await api.deleteJob(jobId);
        await refreshLiveWorkflow(selectedWorkflowId);
        if (selectedJobId === jobId) setSelectedJobId(null);
        showBanner('success', `Deleted job #${jobId}.`);
      } catch (err) {
        showBanner('error', err.message);
      }
      return;
    }
    setSimState((prev) => ({
      ...prev,
      jobs: prev.jobs.filter((j) => j.id !== jobId),
      dependencies: prev.dependencies.filter((d) => d.jobId !== jobId && d.dependsOnJobId !== jobId),
    }));
    if (selectedJobId === jobId) setSelectedJobId(null);
  };

  const handleAddDependency = async (e) => {
    e.preventDefault();
    const parentId = Number(depParentId);
    const childId = Number(depChildId);
    if (!parentId || !childId) return;

    const depObj = { jobId: childId, dependsOnJobId: parentId };
    try {
      validateAndSortDag(currentJobs, [...currentDeps, { id: -999, ...depObj }]);
    } catch (err) {
      showBanner('error', `Edge rejected: ${err.message}`);
      return;
    }

    if (mode === 'live') {
      try {
        await api.addDependency(depObj);
        await refreshLiveWorkflow(selectedWorkflowId);
        showBanner('success', `Added dependency #${parentId} → #${childId}.`);
      } catch (err) {
        showBanner('error', err.message);
      }
      return;
    }
    const id = Math.max(0, ...simState.dependencies.map((d) => d.id)) + 1;
    setSimState((prev) => ({ ...prev, dependencies: [...prev.dependencies, { id, ...depObj }] }));
    showBanner('success', `Added dependency #${parentId} → #${childId}.`);
  };

  const filteredOutbox = useMemo(() => {
    if (outboxFilter === 'dlq') return outboxEvents.filter((o) => o.topic.toLowerCase().includes('dlq'));
    if (outboxFilter === 'pending') return outboxEvents.filter((o) => !o.processed);
    return outboxEvents;
  }, [outboxEvents, outboxFilter]);

  const promPreview =
    prometheusText ||
    `# HELP flowforge_jobs_completed_total Total successfully finished jobs
# TYPE flowforge_jobs_completed_total counter
flowforge_jobs_completed_total ${summary.completedJobs}.0
# HELP flowforge_jobs_failed_total Total failed job attempts
# TYPE flowforge_jobs_failed_total counter
flowforge_jobs_failed_total ${summary.failedJobs}.0
# HELP flowforge_jobs_dlq_total Total jobs exhausted retries and pushed to DLQ
# TYPE flowforge_jobs_dlq_total counter
flowforge_jobs_dlq_total ${summary.dlqJobs}.0
# HELP flowforge_jobs_duration_seconds Average simulated job duration
# TYPE flowforge_jobs_duration_seconds gauge
flowforge_jobs_duration_seconds ${(avgDurationMs / 1000).toFixed(3)}`;

  return (
    <div className="console">
      <aside className="sidebar">
        <button className="brand brand-btn" onClick={onBackHome}>
          <span className="brand-mark"><IconLogo size={20} /></span>
          <span>FlowForge</span>
        </button>

        <div className="mode-card">
          <div className="mode-row">
            <span className={`dot ${mode === 'live' ? 'dot-green' : 'dot-cyan'}`} />
            <strong>{mode === 'live' ? 'Live Spring API' : mode === 'checking' ? 'Probing API…' : 'Interactive Simulator'}</strong>
          </div>
          <p>{mode === 'live' ? 'PostgreSQL · Kafka · Redis connected' : 'In-browser DAG & Outbox engine active'}</p>
          <button className="btn btn-xs btn-secondary" onClick={probeBackend}>
            <IconRefresh size={12} />
            <span>Re-check API</span>
          </button>
        </div>

        <nav className="side-nav">
          {[
            ['overview', 'Command Overview'],
            ['studio', 'DAG Studio & Builder'],
            ['outbox', 'Outbox & DLQ Inspector'],
            ['executions', 'Runs & Prometheus'],
          ].map(([id, label]) => (
            <button key={id} className={`side-link ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </nav>

        <div className="side-foot">
          <button className="side-link" onClick={onBackHome}>← Product Website</button>
          <a className="side-link" href="https://github.com/ayushgr2005-ui/FlowForge" target="_blank" rel="noreferrer">
            GitHub Repo ↗
          </a>
        </div>
      </aside>

      <main className="console-main">
        <header className="console-top">
          <div>
            <h1>
              {tab === 'overview' && 'Command Overview'}
              {tab === 'studio' && 'DAG Studio & Execution Engine'}
              {tab === 'outbox' && 'Transactional Outbox & DLQ'}
              {tab === 'executions' && 'Execution History & Metrics'}
            </h1>
            <p className="muted">
              {mode === 'live'
                ? 'Synced directly with Spring Boot REST API & Micrometer'
                : 'Mirroring Java DagValidationService, OutboxPublisher & JobWorkerConsumer'}
            </p>
          </div>
          <div className="top-actions">
            <select
              className="input"
              value={selectedWorkflowId || ''}
              onChange={(e) => handleSelectWorkflow(e.target.value)}
              aria-label="Select workflow"
            >
              {workflows.map((wf) => (
                <option key={wf.id} value={wf.id}>
                  #{wf.id} · {wf.name}
                </option>
              ))}
            </select>
            <button className="btn btn-primary" disabled={isRunning} onClick={() => handleTrigger(false)}>
              <IconPlay size={14} />
              <span>{isRunning ? 'Executing…' : 'Run Pipeline'}</span>
            </button>
          </div>
        </header>

        {banner && (
          <div className={`banner banner-${banner.type}`}>
            <span>{banner.text}</span>
            <button className="icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">×</button>
          </div>
        )}

        {tab === 'overview' && (
          <div className="stack">
            <div className="kpi-grid">
              <div className="card kpi"><span>Workflows</span><strong>{summary.workflows}</strong><small>{summary.jobs} total job nodes</small></div>
              <div className="card kpi"><span>Completed Jobs</span><strong className="c-green">{summary.completedJobs}</strong><small>{summary.executions} pipeline runs</small></div>
              <div className="card kpi"><span>Retry / Failed</span><strong className="c-amber">{summary.failedJobs}</strong><small>Exponential PG outbox backoff</small></div>
              <div className="card kpi"><span>Dead-Letter (DLQ)</span><strong className="c-red">{summary.dlqJobs}</strong><small>{summary.dlqOutboxEvents} DLQ outbox events</small></div>
              <div className="card kpi"><span>Pending Outbox</span><strong className="c-cyan">{summary.pendingOutbox}</strong><small>PESSIMISTIC_WRITE queue</small></div>
              <div className="card kpi"><span>Avg Duration</span><strong>{avgDurationMs} ms</strong><small>Micrometer job timer</small></div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <div className="mini-label">ACTIVE WORKFLOW TOPOLOGY</div>
                  <div className="card-title">{workflows.find((w) => w.id === Number(selectedWorkflowId))?.name || 'Workflow'}</div>
                </div>
                <div className="btn-row">
                  <button className="btn btn-secondary btn-sm" onClick={() => handleTrigger(true)} disabled={isRunning}>
                    <IconAlert size={13} /> Simulate 504 Retry
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={handleCycleTest}>
                    Test Cycle Guard
                  </button>
                </div>
              </div>
              <DagCanvas jobs={currentJobs} dependencies={currentDeps} jobStates={jobStatesMap} selectedJobId={selectedJob?.id} onSelectJob={(id) => { setSelectedJobId(id); setTab('studio'); }} compact />
            </div>

            <div className="card">
              <div className="card-head">
                <div className="card-title">Recent Executions</div>
                <button className="btn btn-xs btn-secondary" onClick={() => setTab('executions')}>View all</button>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Run ID</th><th>Workflow</th><th>Status</th><th>Started</th><th>Ended</th><th>Action</th></tr></thead>
                  <tbody>
                    {executions.slice(0, 6).map((ex) => (
                      <tr key={ex.id}>
                        <td><code>#{ex.id}</code></td>
                        <td>{workflows.find((w) => w.id === ex.workflowId)?.name || `Workflow #${ex.workflowId}`}</td>
                        <td><span className={`status-chip ${STATUS_BADGE[ex.status] || 'chip-muted'}`}>{ex.status}</span></td>
                        <td className="muted">{formatTime(ex.startedAt)}</td>
                        <td className="muted">{formatTime(ex.endedAt)}</td>
                        <td>
                          <button className="btn btn-xs btn-secondary" onClick={() => { setSelectedWorkflowId(ex.workflowId); setActiveExecutionId(ex.id); setTab('studio'); }}>
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'studio' && (
          <div className="stack">
            <div className="studio-toolbar card">
              <div className="btn-row">
                <button className="btn btn-primary btn-sm" disabled={isRunning} onClick={() => handleTrigger(false)}>
                  <IconPlay size={13} /> Run Clean Pipeline
                </button>
                <button className="btn btn-secondary btn-sm" disabled={isRunning || mode === 'live'} onClick={() => handleTrigger(true)} title={mode === 'live' ? 'Simulated fault button works in Simulator mode' : 'Inject transient HTTP 504'}>
                  <IconAlert size={13} /> Simulate 504 Retry
                </button>
                <button className="btn btn-secondary btn-sm" onClick={handleCycleTest}>
                  Inject Cycle (Verify Guard)
                </button>
              </div>
              <div className="run-meta">
                <span>ACTIVE RUN: <code>{activeExecutionId ? `#${activeExecutionId}` : 'None'}</code></span>
                <span>NODES: <strong>{currentJobs.length}</strong></span>
                <span>EDGES: <strong>{currentDeps.length}</strong></span>
              </div>
            </div>

            <div className="studio-grid">
              <div className="card">
                <div className="card-head">
                  <div className="card-title">Topological DAG Graph (Kahn&apos;s Layout)</div>
                  <span className="status-chip chip-cyan">CLICK NODE TO INSPECT</span>
                </div>
                <DagCanvas
                  jobs={currentJobs}
                  dependencies={currentDeps}
                  jobStates={jobStatesMap}
                  selectedJobId={selectedJob?.id}
                  onSelectJob={setSelectedJobId}
                />
              </div>

              <div className="card inspector">
                <div className="mini-label">NODE INSPECTOR</div>
                {selectedJob ? (
                  <>
                    <div className="inspector-head">
                      <h3>{selectedJob.name}</h3>
                      <button className="icon-btn danger" onClick={() => handleDeleteJob(selectedJob.id)} title="Delete job">
                        <IconTrash size={14} />
                      </button>
                    </div>
                    <div className="kv-list">
                      <div><span>Job ID</span><code>#{selectedJob.id}</code></div>
                      <div><span>Job Type</span><code>{selectedJob.type}</code></div>
                      <div><span>Payload</span><code>{selectedJob.payload || '—'}</code></div>
                      <div><span>Execution State</span><span className={`status-chip ${STATUS_BADGE[selectedJobExec?.status] || 'chip-muted'}`}>{selectedJobExec?.status || 'IDLE'}</span></div>
                      <div><span>Retry Attempts</span><strong>{selectedJobExec ? `${selectedJobExec.retryCount} / ${selectedJobExec.maxRetries}` : '0 / 3'}</strong></div>
                      <div><span>Last Heartbeat</span><span className="muted">{formatTime(selectedJobExec?.lastHeartbeat)}</span></div>
                    </div>
                    <div className="output-block">
                      <div className="mini-label">UPSTREAM / OUTPUT DATA</div>
                      <code>{selectedJobExec?.outputData || 'Run the workflow to inspect computed payload.'}</code>
                    </div>
                  </>
                ) : (
                  <p className="muted">No jobs in this workflow yet. Use the builder below to add nodes.</p>
                )}
              </div>
            </div>

            <div className="three-col">
              <form className="card form-card" onSubmit={handleCreateWorkflow}>
                <div className="mini-label">NEW WORKFLOW</div>
                <input className="input" placeholder="e.g. Fraud Feature Sync" value={newWorkflowName} onChange={(e) => setNewWorkflowName(e.target.value)} />
                <button className="btn btn-secondary btn-sm" type="submit"><IconPlus size={13} /> Create Workflow</button>
              </form>

              <form className="card form-card" onSubmit={handleCreateJob}>
                <div className="mini-label">ADD JOB NODE</div>
                <input className="input" placeholder="Job name" value={newJobName} onChange={(e) => setNewJobName(e.target.value)} />
                <div className="form-row">
                  <select className="input" value={newJobType} onChange={(e) => setNewJobType(e.target.value)}>
                    <option value="LOG">LOG</option>
                    <option value="COMPUTE">COMPUTE</option>
                    <option value="TRANSFORM">TRANSFORM</option>
                    <option value="HTTP_DISPATCH">HTTP_DISPATCH</option>
                  </select>
                  <input className="input" placeholder="Payload" value={newJobPayload} onChange={(e) => setNewJobPayload(e.target.value)} />
                </div>
                <button className="btn btn-secondary btn-sm" type="submit"><IconPlus size={13} /> Add Job</button>
              </form>

              <form className="card form-card" onSubmit={handleAddDependency}>
                <div className="mini-label">ADD DEPENDENCY EDGE</div>
                <div className="form-row">
                  <select className="input" value={depParentId} onChange={(e) => setDepParentId(e.target.value)}>
                    <option value="">Parent job…</option>
                    {currentJobs.map((j) => <option key={j.id} value={j.id}>#{j.id} {j.name}</option>)}
                  </select>
                  <select className="input" value={depChildId} onChange={(e) => setDepChildId(e.target.value)}>
                    <option value="">Child job…</option>
                    {currentJobs.map((j) => <option key={j.id} value={j.id}>#{j.id} {j.name}</option>)}
                  </select>
                </div>
                <button className="btn btn-secondary btn-sm" type="submit"><IconCheck size={13} /> Link Edge (DAG Checked)</button>
              </form>
            </div>
          </div>
        )}

        {tab === 'outbox' && (
          <div className="stack">
            <div className="card">
              <div className="card-head">
                <div>
                  <div className="mini-label">POSTGRESQL TRANSACTIONAL OUTBOX</div>
                  <div className="card-title">Outbox Events &amp; Dead-Letter Queue</div>
                </div>
                <div className="btn-row">
                  {[['all', 'All'], ['pending', 'Pending'], ['dlq', 'DLQ Only']].map(([k, lbl]) => (
                    <button key={k} className={`btn btn-xs ${outboxFilter === k ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setOutboxFilter(k)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>ID</th><th>Aggregate</th><th>Kafka Topic</th><th>State</th><th>Available At</th><th>Payload</th></tr></thead>
                  <tbody>
                    {filteredOutbox.map((ev) => (
                      <tr key={ev.id}>
                        <td><code>#{ev.id}</code></td>
                        <td><code>{ev.aggregateId}</code></td>
                        <td><span className={`status-chip ${ev.topic.includes('dlq') ? 'chip-red' : 'chip-cyan'}`}>{ev.topic}</span></td>
                        <td><span className={`status-chip ${ev.processed ? 'chip-green' : 'chip-amber'}`}>{ev.processed ? 'PUBLISHED' : 'PENDING'}</span></td>
                        <td className="muted">{formatTime(ev.availableAt)}</td>
                        <td><code className="payload-cell">{ev.payload}</code></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'executions' && (
          <div className="two-col">
            <div className="card">
              <div className="card-head">
                <div className="card-title">Pipeline Execution History</div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Run</th><th>Workflow</th><th>Status</th><th>Started</th><th></th></tr></thead>
                  <tbody>
                    {executions.map((ex) => (
                      <tr key={ex.id}>
                        <td><code>#{ex.id}</code></td>
                        <td>{workflows.find((w) => w.id === ex.workflowId)?.name || `Workflow #${ex.workflowId}`}</td>
                        <td><span className={`status-chip ${STATUS_BADGE[ex.status] || 'chip-muted'}`}>{ex.status}</span></td>
                        <td className="muted">{formatTime(ex.startedAt)}</td>
                        <td>
                          <button className="btn btn-xs btn-secondary" onClick={() => { setSelectedWorkflowId(ex.workflowId); setActiveExecutionId(ex.id); setTab('studio'); }}>
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <div className="mini-label">MICROMETER / ACTUATOR</div>
                  <div className="card-title">Prometheus Scrape Output</div>
                </div>
                <span className="status-chip chip-green">/actuator/prometheus</span>
              </div>
              <pre className="prom-box">{promPreview}</pre>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
