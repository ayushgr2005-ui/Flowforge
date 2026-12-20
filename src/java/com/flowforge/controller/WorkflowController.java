package com.flowforge.controller;

import com.flowforge.model.*;
import com.flowforge.model.Enums.JobStatus;
import com.flowforge.repository.*;
import com.flowforge.service.DagValidationService;
import com.flowforge.service.ExecutionCoordinator;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api")
public class WorkflowController {

    private final WorkflowRepository workflowRepo;
    private final JobRepository jobRepo;
    private final JobDependencyRepository depRepo;
    private final WorkflowExecutionRepository workflowExecutionRepo;
    private final JobExecutionRepository jobExecutionRepo;
    private final OutboxEventRepository outboxRepo;
    private final ExecutionCoordinator coordinator;
    private final DagValidationService dagValidator;

    public WorkflowController(WorkflowRepository workflowRepo,
                              JobRepository jobRepo,
                              JobDependencyRepository depRepo,
                              WorkflowExecutionRepository workflowExecutionRepo,
                              JobExecutionRepository jobExecutionRepo,
                              OutboxEventRepository outboxRepo,
                              ExecutionCoordinator coordinator,
                              DagValidationService dagValidator) {
        this.workflowRepo = workflowRepo;
        this.jobRepo = jobRepo;
        this.depRepo = depRepo;
        this.workflowExecutionRepo = workflowExecutionRepo;
        this.jobExecutionRepo = jobExecutionRepo;
        this.outboxRepo = outboxRepo;
        this.coordinator = coordinator;
        this.dagValidator = dagValidator;
    }

    @GetMapping("/workflows")
    public List<Workflow> listWorkflows() {
        return workflowRepo.findAll();
    }

    @GetMapping("/workflows/{workflowId}/jobs")
    public ResponseEntity<List<Job>> listJobs(@PathVariable Long workflowId) {
        if (!workflowRepo.existsById(workflowId)) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(jobRepo.findByWorkflowId(workflowId));
    }

    @GetMapping("/workflows/{workflowId}/dependencies")
    public ResponseEntity<List<JobDependency>> listDependencies(@PathVariable Long workflowId) {
        if (!workflowRepo.existsById(workflowId)) {
            return ResponseEntity.notFound().build();
        }
        Set<Long> jobIds = jobRepo.findByWorkflowId(workflowId).stream()
                .map(Job::getId)
                .collect(Collectors.toSet());
        List<JobDependency> deps = depRepo.findAll().stream()
                .filter(d -> jobIds.contains(d.getJobId()) && jobIds.contains(d.getDependsOnJobId()))
                .toList();
        return ResponseEntity.ok(deps);
    }

    @PostMapping("/workflows")
    public ResponseEntity<?> createWorkflow(@RequestBody Map<String, String> body) {
        String name = body == null ? null : body.get("name");
        if (name == null || name.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Workflow name is required."));
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(workflowRepo.save(new Workflow(name.trim())));
    }

    @PostMapping("/jobs")
    public ResponseEntity<?> createJob(@RequestBody Job job) {
        if (job == null || job.getWorkflowId() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "workflowId is required."));
        }
        if (!workflowRepo.existsById(job.getWorkflowId())) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Workflow " + job.getWorkflowId() + " not found."));
        }
        if (job.getName() == null || job.getName().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Job name is required."));
        }
        if (job.getType() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Job type is required."));
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(jobRepo.save(job));
    }

    @DeleteMapping("/jobs/{jobId}")
    @Transactional
    public ResponseEntity<?> deleteJob(@PathVariable Long jobId) {
        if (!jobRepo.existsById(jobId)) {
            return ResponseEntity.notFound().build();
        }
        depRepo.deleteByJobIdOrDependsOnJobId(jobId, jobId);
        jobRepo.deleteById(jobId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/dependencies")
    public ResponseEntity<?> addDependency(@RequestBody JobDependency dep) {
        if (dep == null || dep.getJobId() == null || dep.getDependsOnJobId() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "jobId and dependsOnJobId are required."));
        }
        if (dep.getJobId().equals(dep.getDependsOnJobId())) {
            return ResponseEntity.badRequest().body(Map.of("error", "A job cannot depend on itself (cycle)."));
        }
        Job child = jobRepo.findById(dep.getJobId()).orElse(null);
        Job parent = jobRepo.findById(dep.getDependsOnJobId()).orElse(null);
        if (child == null || parent == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Both child and parent jobs must exist."));
        }
        if (!child.getWorkflowId().equals(parent.getWorkflowId())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Dependencies cannot cross workflow boundaries."));
        }
        if (depRepo.existsByJobIdAndDependsOnJobId(dep.getJobId(), dep.getDependsOnJobId())) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", "Dependency already exists."));
        }

        // Validate DAG acyclicity before persisting the edge
        List<Job> wfJobs = jobRepo.findByWorkflowId(child.getWorkflowId());
        Set<Long> jobIds = wfJobs.stream().map(Job::getId).collect(Collectors.toSet());
        List<JobDependency> candidateDeps = new ArrayList<>(
                depRepo.findAll().stream()
                        .filter(d -> jobIds.contains(d.getJobId()) && jobIds.contains(d.getDependsOnJobId()))
                        .toList()
        );
        candidateDeps.add(dep);
        try {
            dagValidator.validateAcyclic(wfJobs, candidateDeps);
        } catch (IllegalStateException | IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }

        return ResponseEntity.status(HttpStatus.CREATED).body(depRepo.save(dep));
    }

    @DeleteMapping("/dependencies/{dependencyId}")
    public ResponseEntity<?> deleteDependency(@PathVariable Long dependencyId) {
        if (!depRepo.existsById(dependencyId)) {
            return ResponseEntity.notFound().build();
        }
        depRepo.deleteById(dependencyId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/executions/trigger/{workflowId}")
    public ResponseEntity<?> trigger(@PathVariable Long workflowId) {
        try {
            Long executionId = coordinator.triggerWorkflow(workflowId);
            return ResponseEntity.ok(Map.of("executionId", executionId, "status", "TRIGGERED"));
        } catch (IllegalStateException | IllegalArgumentException validationEx) {
            HttpStatus status = validationEx.getMessage() != null && validationEx.getMessage().contains("not found")
                    ? HttpStatus.NOT_FOUND : HttpStatus.BAD_REQUEST;
            return ResponseEntity.status(status).body(Map.of("error", validationEx.getMessage()));
        }
    }

    @GetMapping("/executions")
    public List<WorkflowExecution> listExecutions() {
        return workflowExecutionRepo.findTop50ByOrderByStartedAtDesc();
    }

    @GetMapping("/executions/{executionId}/status")
    public ResponseEntity<List<JobExecution>> getStatus(@PathVariable Long executionId) {
        if (!workflowExecutionRepo.existsById(executionId)) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(jobExecutionRepo.findByExecutionId(executionId));
    }

    @GetMapping("/outbox")
    public List<OutboxEvent> listOutboxEvents() {
        return outboxRepo.findTop100ByOrderByCreatedAtDesc();
    }

    @GetMapping("/dashboard/summary")
    public Map<String, Object> getSummary() {
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("workflows", workflowRepo.count());
        summary.put("jobs", jobRepo.count());
        summary.put("executions", workflowExecutionRepo.count());
        summary.put("completedJobs", jobExecutionRepo.countByStatus(JobStatus.SUCCESS));
        summary.put("runningJobs", jobExecutionRepo.countByStatus(JobStatus.RUNNING));
        summary.put("failedJobs", jobExecutionRepo.countByStatus(JobStatus.FAILED));
        summary.put("dlqJobs", jobExecutionRepo.countByStatus(JobStatus.DEAD_LETTER));
        summary.put("pendingOutbox", outboxRepo.countByProcessedFalse());
        summary.put("dlqOutboxEvents", outboxRepo.countByTopicContainingIgnoreCase("dlq"));
        return summary;
    }
}
