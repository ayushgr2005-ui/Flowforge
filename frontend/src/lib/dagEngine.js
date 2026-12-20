// Exact JS mirror of com.flowforge.service.DagValidationService (Kahn's Algorithm)
export function validateAndSortDag(jobs, dependencies) {
  const inDegree = new Map();
  const adjacency = new Map();
  const jobById = new Map();

  for (const job of jobs) {
    if (inDegree.has(job.id)) {
      throw new Error(`Duplicate job ID: ${job.id}`);
    }
    inDegree.set(job.id, 0);
    adjacency.set(job.id, []);
    jobById.set(job.id, job);
  }

  const seenEdges = new Set();
  for (const dep of dependencies) {
    const parent = Number(dep.dependsOnJobId);
    const child = Number(dep.jobId);
    if (!adjacency.has(parent) || !adjacency.has(child)) {
      throw new Error('Dependency references a job outside this workflow.');
    }
    if (parent === child) {
      throw new Error('Self-loop detected: a job cannot depend on itself.');
    }
    const edgeKey = `${parent}->${child}`;
    if (seenEdges.has(edgeKey)) {
      throw new Error(`Duplicate dependency: ${edgeKey}`);
    }
    seenEdges.add(edgeKey);
    adjacency.get(parent).push(child);
    inDegree.set(child, inDegree.get(child) + 1);
  }

  const layer = new Map();
  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(id);
      layer.set(id, 0);
    }
  }

  const order = [];
  while (queue.length > 0) {
    const current = queue.shift();
    order.push(current);
    const currentLayer = layer.get(current) || 0;

    for (const neighbor of adjacency.get(current)) {
      layer.set(neighbor, Math.max(layer.get(neighbor) ?? 0, currentLayer + 1));
      const nextDeg = inDegree.get(neighbor) - 1;
      inDegree.set(neighbor, nextDeg);
      if (nextDeg === 0) {
        queue.push(neighbor);
      }
    }
  }

  if (order.length !== jobs.length) {
    throw new Error('Cyclic dependency detected. Workflow execution rejected (Kahn\'s Algorithm).');
  }

  return { order, layer, adjacency, jobById };
}

// Computes crisp SVG node coordinates by topological layer
export function computeDagLayout(jobs, dependencies, options = {}) {
  const nodeWidth = options.nodeWidth || 212;
  const nodeHeight = options.nodeHeight || 86;
  const colGap = options.colGap || 86;
  const rowGap = options.rowGap || 38;
  const padX = options.padX || 36;
  const padY = options.padY || 36;

  if (!jobs.length) {
    return { positions: new Map(), width: 640, height: 260, nodeWidth, nodeHeight, isValid: true };
  }

  let layerMap = new Map();
  let isValid = true;
  let error = null;

  try {
    const res = validateAndSortDag(jobs, dependencies);
    layerMap = res.layer;
  } catch (err) {
    isValid = false;
    error = err.message;
    jobs.forEach((j, idx) => layerMap.set(j.id, idx % 3));
  }

  const columns = new Map();
  for (const job of jobs) {
    const col = layerMap.get(job.id) ?? 0;
    if (!columns.has(col)) columns.set(col, []);
    columns.get(col).push(job);
  }

  const sortedCols = Array.from(columns.keys()).sort((a, b) => a - b);
  const maxRows = Math.max(...sortedCols.map((c) => columns.get(c).length), 1);

  const width = padX * 2 + sortedCols.length * nodeWidth + Math.max(0, sortedCols.length - 1) * colGap;
  const height = padY * 2 + maxRows * nodeHeight + Math.max(0, maxRows - 1) * rowGap;

  const positions = new Map();
  sortedCols.forEach((col, colIdx) => {
    const colJobs = columns.get(col);
    const colTotalHeight = colJobs.length * nodeHeight + Math.max(0, colJobs.length - 1) * rowGap;
    const startY = (height - colTotalHeight) / 2;
    const x = padX + colIdx * (nodeWidth + colGap);

    colJobs.forEach((job, rowIdx) => {
      positions.set(job.id, {
        x,
        y: startY + rowIdx * (nodeHeight + rowGap),
        col: colIdx,
      });
    });
  });

  return { positions, width, height, nodeWidth, nodeHeight, isValid, error };
}

// Seed data mirroring com.flowforge.config.DataInitializer
export function createSeedState() {
  const now = new Date();
  const iso = (offsetSec = 0) => new Date(now.getTime() + offsetSec * 1000).toISOString();

  return {
    workflows: [
      { id: 1, name: 'Distributed ETL & ML Pipeline', createdAt: iso(-3600) },
      { id: 2, name: 'Payment Reconciliation Batch', createdAt: iso(-1800) },
    ],
    jobs: [
      { id: 1, workflowId: 1, name: 'A: Data Ingestion Engine', type: 'LOG', payload: 'RAW_STREAM_INGESTED' },
      { id: 2, workflowId: 1, name: 'B: Feature Compute', type: 'COMPUTE', payload: 'VECTOR_EMBEDDING_1024D' },
      { id: 3, workflowId: 1, name: 'C: Token Normalizer', type: 'TRANSFORM', payload: 'TEXT_TRANSFORM_LOWER' },
      { id: 4, workflowId: 1, name: 'D: External Sync Dispatch', type: 'HTTP_DISPATCH', payload: 'https://api.tier1.io/v1/sync' },
      { id: 5, workflowId: 2, name: 'Fetch Ledger Snapshot', type: 'LOG', payload: 'LEDGER_UTC_00' },
      { id: 6, workflowId: 2, name: 'Hash Checksum Audit', type: 'COMPUTE', payload: 'SHA256_VERIFY' },
      { id: 7, workflowId: 2, name: 'Normalize Settlement Feed', type: 'TRANSFORM', payload: 'ISO_20022_FMT' },
      { id: 8, workflowId: 2, name: 'Webhook Settlement Alert', type: 'HTTP_DISPATCH', payload: 'https://ops.internal/reconcile' },
    ],
    dependencies: [
      { id: 1, jobId: 2, dependsOnJobId: 1 },
      { id: 2, jobId: 3, dependsOnJobId: 1 },
      { id: 3, jobId: 4, dependsOnJobId: 2 },
      { id: 4, jobId: 4, dependsOnJobId: 3 },
      { id: 5, jobId: 6, dependsOnJobId: 5 },
      { id: 6, jobId: 7, dependsOnJobId: 5 },
      { id: 7, jobId: 8, dependsOnJobId: 6 },
      { id: 8, jobId: 8, dependsOnJobId: 7 },
    ],
    executions: [
      { id: 101, workflowId: 1, status: 'COMPLETED', startedAt: iso(-920), endedAt: iso(-916) },
      { id: 100, workflowId: 2, status: 'FAILED', startedAt: iso(-1480), endedAt: iso(-1468) },
    ],
    jobExecutionsByRun: {
      101: [
        { id: 1, executionId: 101, jobId: 1, status: 'SUCCESS', retryCount: 0, maxRetries: 3, outputData: 'LOGGED(A: Data Ingestion Engine)', lastHeartbeat: iso(-919), startedAt: iso(-920), completedAt: iso(-919) },
        { id: 2, executionId: 101, jobId: 2, status: 'SUCCESS', retryCount: 0, maxRetries: 3, outputData: 'COMPUTE_SHA256(184920341)', lastHeartbeat: iso(-917), startedAt: iso(-919), completedAt: iso(-917) },
        { id: 3, executionId: 101, jobId: 3, status: 'SUCCESS', retryCount: 0, maxRetries: 3, outputData: 'TRANSFORMED(logged(a: data ingestion engine))', lastHeartbeat: iso(-918), startedAt: iso(-919), completedAt: iso(-918) },
        { id: 4, executionId: 101, jobId: 4, status: 'SUCCESS', retryCount: 1, maxRetries: 3, outputData: 'HTTP_200_DISPATCHED', lastHeartbeat: iso(-916), startedAt: iso(-917), completedAt: iso(-916) },
      ],
      100: [
        { id: 5, executionId: 100, jobId: 5, status: 'SUCCESS', retryCount: 0, maxRetries: 3, outputData: 'LOGGED(Fetch Ledger Snapshot)', lastHeartbeat: iso(-1479), startedAt: iso(-1480), completedAt: iso(-1479) },
        { id: 6, executionId: 100, jobId: 6, status: 'SUCCESS', retryCount: 0, maxRetries: 3, outputData: 'COMPUTE_SHA256(9021142)', lastHeartbeat: iso(-1477), startedAt: iso(-1479), completedAt: iso(-1477) },
        { id: 7, executionId: 100, jobId: 7, status: 'SUCCESS', retryCount: 0, maxRetries: 3, outputData: 'TRANSFORMED(logged(fetch ledger snapshot))', lastHeartbeat: iso(-1478), startedAt: iso(-1479), completedAt: iso(-1478) },
        { id: 8, executionId: 100, jobId: 8, status: 'DEAD_LETTER', retryCount: 3, maxRetries: 3, outputData: '504 Gateway Timeout (exhausted 3 retries)', lastHeartbeat: iso(-1468), startedAt: iso(-1477), completedAt: iso(-1468) },
      ],
    },
    outbox: [
      { id: 12, aggregateType: 'JOB_EXECUTION', aggregateId: '101:4', topic: 'workflow-job-execution', payload: '{"executionId":101,"jobId":4,"retryAttempt":1,"inputContext":"COMPUTE_SHA256(184920341) | TRANSFORMED(...)"}', processed: true, createdAt: iso(-917), availableAt: iso(-916) },
      { id: 11, aggregateType: 'JOB_EXECUTION', aggregateId: '101:3', topic: 'workflow-job-execution', payload: '{"executionId":101,"jobId":3,"retryAttempt":0,"inputContext":"LOGGED(A: Data Ingestion Engine)"}', processed: true, createdAt: iso(-919), availableAt: iso(-919) },
      { id: 10, aggregateType: 'JOB_EXECUTION', aggregateId: '101:2', topic: 'workflow-job-execution', payload: '{"executionId":101,"jobId":2,"retryAttempt":0,"inputContext":"LOGGED(A: Data Ingestion Engine)"}', processed: true, createdAt: iso(-919), availableAt: iso(-919) },
      { id: 9, aggregateType: 'JOB_DEAD_LETTER', aggregateId: '100:8', topic: 'workflow-job-dlq', payload: '{"executionId":100,"jobId":8,"reason":"504 Gateway Timeout"}', processed: true, createdAt: iso(-1468), availableAt: iso(-1468) },
    ],
    metrics: {
      completed: 7,
      failed: 4,
      dlq: 1,
      durationsMs: [120, 1210, 145, 680, 118, 1190, 132],
    },
  };
}
