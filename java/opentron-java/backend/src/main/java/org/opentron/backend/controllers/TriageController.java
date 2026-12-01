package org.opentron.backend.controllers;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.opentron.backend.dto.TriageEvaluationRequest;
import org.opentron.backend.dto.TriageEvaluationResponse;
import org.opentron.backend.triage.TriageService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import jakarta.validation.Valid;

@RestController
@RequestMapping("/v1/triage")
@Validated
public class TriageController {

    private final TriageService triageService;
    private final String apiKey;

    public TriageController(
            TriageService triageService,
            @Value("${opentron.triage.api-key:}") String apiKey) {
        this.triageService = triageService;
        this.apiKey = apiKey;
    }

    @PostMapping("/evaluate")
    public ResponseEntity<?> evaluate(
            @Valid @RequestBody TriageEvaluationRequest request,
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization) {
        if (apiKey == null || apiKey.isBlank()) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(new ErrorResponse("triage_auth_not_configured",
                            "Set OPENTRON_TRIAGE_API_KEY before enabling the triage endpoint."));
        }
        if (!isAuthorized(authorization, apiKey)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .header(HttpHeaders.WWW_AUTHENTICATE, "Bearer")
                    .body(new ErrorResponse("unauthorized", "Valid bearer credentials are required."));
        }
        TriageEvaluationResponse response = triageService.evaluate(request);
        return ResponseEntity.ok(response);
    }

    private static boolean isAuthorized(String authorization, String expectedKey) {
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            return false;
        }
        String suppliedKey = authorization.substring("Bearer ".length());
        if (suppliedKey.isBlank() || suppliedKey.contains(" ")) {
            return false;
        }
        return MessageDigest.isEqual(
                suppliedKey.getBytes(StandardCharsets.UTF_8),
                expectedKey.getBytes(StandardCharsets.UTF_8));
    }

    public record ErrorResponse(String error, String message) {}
}
