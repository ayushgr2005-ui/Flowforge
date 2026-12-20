import React, { useMemo } from 'react';
import { computeDagLayout } from '../lib/dagEngine';

const STATUS_META = {
  IDLE: { label: 'IDLE', color: '#94a3b8', border: '#334155', bg: '#0f172a' },
  BLOCKED: { label: 'BLOCKED', color: '#94a3b8', border: '#334155', bg: '#0f172a' },
  READY: { label: 'READY', color: '#fbbf24', border: '#d97706', bg: 'rgba(120, 53, 15, 0.25)' },
  RUNNING: { label: 'RUNNING', color: '#22d3ee', border: '#06b6d4', bg: 'rgba(8, 51, 68, 0.55)' },
  SUCCESS: { label: 'SUCCESS', color: '#34d399', border: '#059669', bg: 'rgba(6, 78, 59, 0.35)' },
  FAILED: { label: 'RETRYING', color: '#fbbf24', border: '#f59e0b', bg: 'rgba(120, 53, 15, 0.35)' },
  DEAD_LETTER: { label: 'DLQ', color: '#fb7185', border: '#e11d48', bg: 'rgba(136, 19, 55, 0.38)' },
};

export default function DagCanvas({
  jobs,
  dependencies,
  jobStates = {},
  selectedJobId = null,
  onSelectJob,
  compact = false,
}) {
  const layout = useMemo(
    () =>
      computeDagLayout(jobs, dependencies, {
        nodeWidth: compact ? 204 : 230,
        nodeHeight: compact ? 74 : 88,
        colGap: compact ? 64 : 88,
        rowGap: compact ? 28 : 38,
        padX: compact ? 24 : 36,
        padY: compact ? 24 : 36,
      }),
    [jobs, dependencies, compact]
  );

  const { positions, width, height, nodeWidth, nodeHeight } = layout;

  return (
    <div className={`dag-canvas-wrap ${compact ? 'dag-compact' : ''}`}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="dag-svg"
        role="img"
        aria-label="Workflow DAG topology graph"
      >
        <defs>
          <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
          </marker>
          <marker id="arrow-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#22d3ee" />
          </marker>
          <marker id="arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
          </marker>
          <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#fb7185" />
          </marker>
          <pattern id="dag-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.9" fill="#1e293b" />
          </pattern>
        </defs>

        <rect width={width} height={height} fill="url(#dag-grid)" rx="12" />

        {/* Edges */}
        {dependencies.map((dep, idx) => {
          const from = positions.get(Number(dep.dependsOnJobId));
          const to = positions.get(Number(dep.jobId));
          if (!from || !to) return null;

          const x1 = from.x + nodeWidth;
          const y1 = from.y + nodeHeight / 2;
          const x2 = to.x;
          const y2 = to.y + nodeHeight / 2;
          const dx = Math.max(36, Math.abs(x2 - x1) * 0.5);
          const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

          const parentStatus = jobStates[Number(dep.dependsOnJobId)]?.status || 'IDLE';
          const childStatus = jobStates[Number(dep.jobId)]?.status || 'IDLE';

          let stroke = '#475569';
          let marker = 'url(#arrow-muted)';
          let animated = false;

          if (childStatus === 'DEAD_LETTER') {
            stroke = '#fb7185';
            marker = 'url(#arrow-red)';
          } else if (childStatus === 'RUNNING' || (parentStatus === 'SUCCESS' && childStatus === 'READY')) {
            stroke = '#22d3ee';
            marker = 'url(#arrow-cyan)';
            animated = true;
          } else if (parentStatus === 'SUCCESS' && childStatus === 'SUCCESS') {
            stroke = '#34d399';
            marker = 'url(#arrow-green)';
          }

          return (
            <path
              key={dep.id ?? `${dep.dependsOnJobId}-${dep.jobId}-${idx}`}
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth={animated ? 2.4 : 1.9}
              markerEnd={marker}
              className={animated ? 'dag-edge-active' : ''}
            />
          );
        })}

        {/* Nodes */}
        {jobs.map((job) => {
          const pos = positions.get(job.id);
          if (!pos) return null;
          const exec = jobStates[job.id];
          const statusKey = exec?.status || 'IDLE';
          const meta = STATUS_META[statusKey] || STATUS_META.IDLE;
          const isSelected = selectedJobId === job.id;
          const maxChars = compact ? 26 : 29;
          const title = job.name.length > maxChars ? `${job.name.slice(0, maxChars - 1)}…` : job.name;

          return (
            <g
              key={job.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectJob && onSelectJob(job.id)}
              style={{ cursor: onSelectJob ? 'pointer' : 'default' }}
            >
              {statusKey === 'RUNNING' && (
                <rect
                  x="-4"
                  y="-4"
                  width={nodeWidth + 8}
                  height={nodeHeight + 8}
                  rx="13"
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="1.5"
                  className="dag-node-pulse"
                />
              )}
              <rect
                width={nodeWidth}
                height={nodeHeight}
                rx="10"
                fill={meta.bg}
                stroke={isSelected ? '#38bdf8' : meta.border}
                strokeWidth={isSelected ? 2.4 : 1.4}
              />
              <rect
                x="0"
                y="12"
                width="3.5"
                height={nodeHeight - 24}
                rx="2"
                fill={meta.color}
              />
              <text x="14" y="23" fill="#64748b" fontSize="9.5" fontWeight="700" fontFamily="monospace">
                #{job.id} · {job.type}
              </text>
              <circle cx={nodeWidth - 16} cy="19" r="4" fill={meta.color} />
              <text x="14" y={compact ? 43 : 47} fill="#f1f5f9" fontSize={compact ? 11.5 : 12.5} fontWeight="650">
                {title}
              </text>
              <text x="14" y={compact ? 61 : 69} fill={meta.color} fontSize="10" fontWeight="700" fontFamily="monospace">
                {meta.label}
                {exec && exec.retryCount > 0 ? ` · RETRY ${exec.retryCount}/${exec.maxRetries || 3}` : ''}
              </text>
            </g>
          );
        })}
      </svg>

      {!layout.isValid && (
        <div className="dag-cycle-banner">
          {layout.error}
        </div>
      )}
    </div>
  );
}
