package org.opentron.backend.controllers;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verifyNoInteractions;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.opentron.backend.dto.TriageEvaluationRequest;
import org.opentron.backend.dto.TriageEvaluationResponse;
import org.opentron.backend.triage.TriageService;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

class TriageControllerTest {

    private final TriageService triageService = mock(TriageService.class);
    private final TriageEvaluationRequest request =
            new TriageEvaluationRequest("OPS-1", "Triage issue", null, null, null, List.of(), null);

    @Test
    void returnsUnavailableWhenBearerKeyIsNotConfigured() {
        TriageController controller = new TriageController(triageService, "");

        ResponseEntity<?> response = controller.evaluate(request, "Bearer token");

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, response.getStatusCode());
        verifyNoInteractions(triageService);
    }

    @Test
    void rejectsInvalidBearerToken() {
        TriageController controller = new TriageController(triageService, "configured-secret");

        ResponseEntity<?> response = controller.evaluate(request, "Bearer wrong-secret");

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
        verifyNoInteractions(triageService);
    }

    @Test
    void rejectsAuthorizationHeadersThatAreNotBearerTokens() {
        TriageController controller = new TriageController(triageService, "configured-secret");

        ResponseEntity<?> response = controller.evaluate(request, "Basic configured-secret");

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
        verifyNoInteractions(triageService);
    }

    @Test
    void evaluatesRequestWithConfiguredBearerToken() {
        TriageController controller = new TriageController(triageService, "configured-secret");
        TriageEvaluationResponse expected = new TriageEvaluationResponse(
                "OPS-1", 0.2, "Low", "Low", "Product triage",
                List.of("knowledge"), List.of(), "trace-1", "Straightforward issue.", false);
        when(triageService.evaluate(request)).thenReturn(expected);

        ResponseEntity<?> response = controller.evaluate(request, "Bearer configured-secret");

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertSame(expected, response.getBody());
        verify(triageService).evaluate(request);
    }
}
