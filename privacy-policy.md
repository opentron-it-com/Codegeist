# TronContext Privacy Notice

## Who operates TronContext

TronContext is operated by JVMAI. For privacy questions or requests, contact
[ciorica.roxana@gmail.com](mailto:ciorica.roxana@gmail.com).

## Information processed

When a user asks TronContext to evaluate a Jira issue, the app may process:

- The Jira issue key, summary, description, issue type, priority, assignee, and
  issue links.
- References and excerpts from linked Confluence pages that the user can
  access.
- Teamwork Graph goal details, when Atlassian permits the app to access them.
- The generated complexity score, recommendation, rationale, routing result,
  context references, and trace identifier.

Issue and linked-work content may contain personal information supplied by
users or other people in the Atlassian site.

## How information is used and shared

The Forge app reads Atlassian data using the invoking user's permissions and
sends the context needed for evaluation over HTTPS to the OpenTron backend.
The backend returns a structured triage recommendation. The evaluation is
read-only; Jira fields are changed only after a user explicitly applies a
recommendation.

The OpenTron triage service stores a trace containing the issue key and the
generated recommendation for auditing and troubleshooting. The current triage
implementation does not put the raw request description or retrieved excerpts
into that trace. Atlassian and its Forge platform also process data as part of
providing Jira, Confluence, and the app runtime, under their own terms and
privacy notices.

The triage endpoint currently uses deterministic rules and does not send the
request to a generative AI model.

## Retention and deletion

There is no automatic trace-retention schedule configured for TronContext.
Trace records may remain in the OpenTron database until an operator deletes
them. Contact the address above to request deletion or ask a site
administrator about the relevant Jira or Confluence content. Deleting source
content does not automatically delete an existing OpenTron trace.

## Hosting and security

The OpenTron backend is hosted on Amazon Web Services in the EU North
(Stockholm) region. App-to-backend requests use HTTPS and authenticated
server-side credentials. Access to Jira and Confluence source content is
subject to the invoking user's Atlassian permissions.

## Privacy requests

Contact [ciorica.roxana@gmail.com](mailto:ciorica.roxana@gmail.com) with
questions or requests concerning information processed by TronContext. The
operator will review and respond to requests as required by applicable law.
