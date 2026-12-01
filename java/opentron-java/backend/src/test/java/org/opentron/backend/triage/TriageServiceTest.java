package org.opentron.backend.triage;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.opentron.backend.dto.TriageEvaluationRequest;
import org.opentron.backend.dto.TriageEvaluationRequest.TeamworkGraphContext;
import org.opentron.backend.storage.entities.TraceLog;
import org.opentron.backend.storage.service.TraceService;

class TriageServiceTest {

    private final TraceService traceService = mock(TraceService.class);
    private final TriageService triageService = new TriageService(traceService, new ObjectMapper());

    @Test
    void evaluatesCrossDomainRiskAndRecordsTraceWithoutIssueText() {
        TraceLog savedTrace = new TraceLog();
        savedTrace.setId(42L);
        when(traceService.logTrace(eq("troncontext-triage"), eq("OPS-1"), anyString(), anyInt()))
                .thenReturn(savedTrace);

        TriageEvaluationRequest request = new TriageEvaluationRequest(
                "OPS-1",
                "Implement Spring Boot API and React UI for production data migration",
                "Roll out the production migration safely across services.",
                "Bug",
                "Low",
                List.of(new TriageEvaluationRequest.TriageContextReference(
                        "decision-1", "Migration plan", "https://example.test/plan", "Approved plan")),
                new TeamworkGraphContext(
                        List.of("Reduce operational risk"),
                        List.of("Platform", "Data", "Product"),
                        List.of("OPS-2", "OPS-3", "OPS-4"),
                        List.of("OPS-5", "OPS-6")));

        var result = triageService.evaluate(request);

        assertTrue(result.complexityScore() >= 0.65);
        assertEquals("High", result.complexity());
        assertEquals("Highest", result.recommendedPriority());
        assertEquals("Cross-functional triage", result.recommendedOwnerHint());
        assertEquals(List.of("backend", "frontend"), result.routingDecision());
        assertEquals("trace-42", result.traceId());
        assertTrue(result.approvalRequired());
        assertEquals("decision-1", result.matchedContextRefs().get(0).id());

        var inputCaptor = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(traceService).logTrace(eq("troncontext-triage"), eq("OPS-1"), inputCaptor.capture(), anyInt());
        assertFalse(inputCaptor.getValue().contains("Roll out the production migration"));
    }

    @Test
    void sparseIssueGetsConservativeLowComplexityAndPreservesExistingPriority() {
        TraceLog savedTrace = new TraceLog();
        savedTrace.setId(7L);
        when(traceService.logTrace(eq("troncontext-triage"), eq("OPS-2"), anyString(), anyInt()))
                .thenReturn(savedTrace);

        TriageEvaluationRequest request = new TriageEvaluationRequest(
                "OPS-2", "Schedule a meeting", null, "Task", "High", null, null);

        var result = triageService.evaluate(request);

        assertTrue(result.complexityScore() < 0.35);
        assertEquals("Low", result.complexity());
        assertEquals("High", result.recommendedPriority());
        assertEquals("Product triage", result.recommendedOwnerHint());
        assertFalse(result.approvalRequired());
    }

    @Test
    void teamworkGraphGoalsContributeToRoutingAndComplexity() {
        TraceLog savedTrace = new TraceLog();
        savedTrace.setId(8L);
        when(traceService.logTrace(eq("troncontext-triage"), eq("OPS-3"), anyString(), anyInt()))
                .thenReturn(savedTrace);

        TriageEvaluationRequest request = new TriageEvaluationRequest(
                "OPS-3",
                "Ship the release",
                "Coordinate a release against the linked product goal.",
                "Task",
                "Low",
                List.of(),
                new TeamworkGraphContext(
                        List.of("Build the React frontend and Spring Boot backend for production"),
                        List.of(),
                        List.of(),
                        List.of()));

        var result = triageService.evaluate(request);

        assertEquals(List.of("backend", "frontend"), result.routingDecision());
        assertEquals("Medium", result.complexity());
        assertTrue(result.rationale().contains("multiple work domains"));
        assertTrue(result.rationale().contains("Risk-sensitive language"));
        assertTrue(result.approvalRequired());
    }
}
