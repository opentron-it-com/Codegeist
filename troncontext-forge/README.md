# TronContext Forge app

TronContext helps software teams triage Jira work using issue details and
available linked context, including Jira work, explicitly linked Confluence
decisions, and Teamwork Graph goals when the current user can access them. It
returns a deterministic complexity score, rationale, priority and routing
suggestions, matched references, and a trace ID. A Jira issue panel presents
the evaluation; a Rovo agent can invoke the same read-only evaluation action.

Applying a recommendation is a separate, explicit Jira action. It preserves an
existing priority when that priority is already higher, adds triage labels, and
posts a comment. Risk-sensitive recommendations are marked for human review.
If the fields update but comment creation fails, the panel reports the partial
result and prevents accidental repeat application.

Opening the panel sends the Jira summary, description, issue type/priority,
assignee display name, related issue keys/dependencies, excerpts from up to
three explicitly linked Confluence pages, and up to five goals linked to the
Jira issue in Teamwork Graph. Confluence page bodies are fetched as the current
user; the app does not run broad Confluence search. Goal links are returned
alongside the OpenTron evaluation for display in the panel.

The Forge manifest requests Jira read/write scopes, Confluence content read,
and Teamwork Graph Jira work-item and Atlassian goal read scopes. Jira writes
occur only after the user clicks Apply. Teamwork Graph is a Forge Preview API;
its results are user-permission-filtered, and missing scopes can appear as an
empty result without an API error. The panel reports query failures and empty
visible goal results as warnings rather than inventing context.

In the current production site, Jira panel evaluation, Apply, and the Rovo
triage action have been exercised. Teamwork Graph goal retrieval has not been
verified: the panel reports an organization-permission error, and the Rovo
action reports that its invocation lacks a site cloud ID. Do not claim the
Teamwork Graph bonus until access is resolved and a real linked goal is
returned.

## Configure and deploy

1. Install a Forge-supported Node.js release (22.23.4+ or 24.22.1+) and the
   Atlassian Forge CLI and authenticate with `forge login`. TronContext is
   already registered in the `JVMAI` Developer Space; its app ID is in
   `manifest.yml`. Do not re-register it, as that creates a new app ID and
   disconnects the existing environments.
2. The backend is deployed to EC2 behind Nginx and CloudFront. Forge calls
   `https://d3rd432lti8ara.cloudfront.net`; the CloudFront origin is
   `api.opentron.it.com` and uses a trusted TLS certificate. Port `8000` stays
   bound to loopback, and origin HTTPS ingress is restricted to CloudFront.
   The backend image can be rebuilt from the repository root with:

   ```sh
   docker build -f java/opentron-java/backend/Dockerfile -t opentron-backend:troncontext .
   ```

   For a single-instance demo, the `embedded` profile requires a persistent
   volume at the container user's `~/.opentron` path and
   `OPENTRON_H2_CONSOLE_ENABLED=false`. For a multi-instance deployment, use
   the `prod` profile with managed PostgreSQL. Set `OPENTRON_TRIAGE_API_KEY`
   in the host's protected secret store. HTTP serves only ACME challenge files;
   never expose the backend without HTTPS and the bearer key.
3. Keep `permissions.external.fetch.backend` and `OPENTRON_BASE_URL` pointed
   at the CloudFront HTTPS URL above. Forge egress is allow-listed at deploy
   time; wildcard access is intentionally not used. Do not use a temporary VS
   Code tunnel as the judge-facing service.
4. Configure Forge environment variables for the environment being deployed:

   ```sh
   forge variables set --environment production OPENTRON_BASE_URL https://d3rd432lti8ara.cloudfront.net
   forge variables set --encrypt --environment production OPENTRON_TRIAGE_API_KEY
   ```

   The second command prompts securely for the secret. Do not pass the secret
   as a command-line argument. Set the same `OPENTRON_TRIAGE_API_KEY` on the
   backend using its hosting platform's secret manager. Never put either
   value in source code or a committed `.env`.
5. From this directory, test, lint, deploy, and install to your Jira Cloud
   site:

   ```sh
   npm install
   npm test
   forge lint
   forge deploy -e production
   forge install --site your-site.atlassian.net --product Jira -e production
   forge install --site your-site.atlassian.net --product Confluence -e production
   ```

The backend's Forge egress hostname must match the configured origin. Requests
to the backend have a 10-second timeout. The Forge module requests
`read:jira-work`, `write:jira-work`, `read:confluence-content.all`,
`read:graph:issue:jira`, and `read:graph:goal:atlassian`. Jira write access is
used only after a user clicks Apply. Installing or upgrading the app requires
accepting the updated scopes.

## Judge access and release checklist

The backend is available at `https://d3rd432lti8ara.cloudfront.net`. The
production Forge app is deployed and installed on
`one-atlas-tyem.atlassian.net`. Sharing is enabled for anyone, and a signed
judge installation link for Jira and Confluence has been generated. Use the
**TronContext judge installation link** saved with the submission artifacts;
do not commit its signed URL to this repository. If it is unavailable or no
longer works, regenerate it in the
[Atlassian distribution console](https://developer.atlassian.com/console/myapps/4a272b25-41cc-4047-ac38-de850d2e49fa/manage/distribution).
The local development tunnel is not a shareable service.

1. Keep the EC2 backend and its persistent data volume available. The host
   stores the API key outside the repository.
2. Keep the CloudFront HTTPS URL in the Forge manifest and production
   `OPENTRON_BASE_URL` variable. Store the matching bearer key as an encrypted
   Forge production variable.
3. Test the judge link from a separate account/site. Verify the issue panel,
   Rovo action, and Apply flow against a disposable issue. Judges must not need
   your local backend or API key.
4. Add the public YouTube demo URL and the judge installation link to Devpost.
   The submission category is **Apps for Software Teams**; the Rovo agent
   supports the Best Agents bonus track.
5. Claim the Teamwork Graph bonus only after the organization permissions and
   Rovo site context are fixed and a real linked goal is returned. Current
   production requests surface warnings instead of verified goal context.

## Local checks

From this directory, run `npm test` for context normalization and configuration
tests and `forge lint` to validate the manifest and Forge bundle. Backend
triage tests live in `java/opentron-java/backend/src/test/java`. Deployment
and installation require the registered Forge app, a configured backend
origin and secret, and an Atlassian site.

## Local VS Code testing

Local testing is for development only; it is not judge access. Forge functions
can run in a tunnel while the backend runs in Docker. The app must first be
deployed and installed in the development environment:

```powershell
npx --yes --package=@forge/cli@latest forge deploy -e development
npx --yes --package=@forge/cli@latest forge install --demo-site --product Jira -e development
```

From the repository root, build the backend image:

```powershell
docker build -f java/opentron-java/backend/Dockerfile -t opentron-backend:troncontext .
```

In one PowerShell terminal, create a temporary API key and start the backend:

```powershell
$node24 = Join-Path $env:LOCALAPPDATA 'Programs\node-v24.22.1-win-x64'
$env:PATH = "$node24;$env:PATH"
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$env:OPENTRON_TRIAGE_API_KEY = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
$rng.Dispose()
$env:OPENTRON_BASE_URL = 'https://<public-vscode-forwarded-origin>'
$env:FORGE_USER_VAR_OPENTRON_BASE_URL = $env:OPENTRON_BASE_URL
$env:FORGE_USER_VAR_OPENTRON_TRIAGE_API_KEY = $env:OPENTRON_TRIAGE_API_KEY
docker run --rm -d --name troncontext-backend-local `
  -p 127.0.0.1:8000:8000 `
  -e SPRING_PROFILES_ACTIVE=embedded `
  -e OPENTRON_TRIAGE_API_KEY `
  -v troncontext-h2:/root/.opentron `
  opentron-backend:troncontext
```

The container ID is printed by `docker run`; the API key is not. Keep this
terminal so the tunnel inherits the same key as the backend. The forwarded
origin must be added to `permissions.external.fetch.backend` and deployed to
the development environment before the Forge tunnel can call it. Since
enabling Public visibility exposes the backend port to the internet while
active, use a temporary key, keep the backend bound to loopback, and turn off
the forward as soon as testing ends. Do not use this setup for judging.

Then start the Forge debugger tunnel:

```powershell
npx --yes --package=@forge/cli@latest forge tunnel --debug `
  --debugFunctionHandlers index.handler index.evaluateIssueAction `
  --debugStartingPort 9229 -e development
```

Forge tunnel runtime variables must use the `FORGE_USER_VAR_` prefix; Forge
removes that prefix before exposing them as `process.env` values to the local
function. Open this Forge project in VS Code and select **Run and Debug:
Attach to Forge Resolver** (port 9229) or **Attach to Forge Rovo Action**
(port 9230). Then open the installed Jira demo site and invoke triage. The
tunnel and backend must remain running while testing.

Stop the tunnel with Ctrl+C, then stop the backend with
`docker stop troncontext-backend-local`. To use the Forge UI, open the Jira
demo site in Chrome or Firefox.
