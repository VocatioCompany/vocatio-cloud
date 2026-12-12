# Vocatio on Azure — Cloud Computing group project

> Report for the Cloud Computing group project (BCSAI, IE University).
> Team: Carlos Alejandro, Enrique Grebler, Jaime Fernández, Guillermo Gámir, Diego Santos.

## 1. Problem

Students in Spain choose a Bachillerato track at 15–16 and a university degree at 17–18, often without a clear idea of what fits them. A single school counsellor may be responsible for hundreds of students. Our application gives each student a short interest questionnaire. Every student receives a personal report with their interest profile and the degrees that best match it, and the counsellor sees the results of the whole class on one page.

It is a small, separate version of Vocatio, a real orientation platform in development. Everything here runs on Azure and uses invented test data only.

## 2. Architecture

![Architecture](docs/architecture.png)

Main path: the student submits the questionnaire → the API stores the result in Cosmos DB and puts a message on a queue → it answers the student immediately. The PDF is produced later: the message wakes the Function, which writes the PDF to Blob Storage, and the student downloads it through the API.

| Component | What it does | Runs on | Always-on / event-driven | Why this service and not the obvious alternative |
|---|---|---|---|---|
| API (`src/api`) | Questionnaire, scoring, student result page, counsellor class panel, PDF download | App Service B1 Linux, container from our ACR, *Always On* enabled (no idle unload) | Always-on | A student can arrive at any time and expects an answer in under a second. App Service gives HTTPS, restarts and a published SLA. Container Instances has no built-in HTTPS or SLA for a public web app. |
| Container Registry | Stores the `vocatio-api` image built from our Dockerfile | Azure Container Registry, Basic | — | Private registry in our subscription, next to the compute; App Service pulls with its managed identity (AcrPull). Docker Hub would be public or need a stored password. |
| Report generator (`src/informes`) | Turns one queue message into one PDF | Azure Functions, Flex Consumption, Python 3.12 | Event-driven (queue trigger) | Work only exists after a submission, and comes in bursts (a whole class in one session). Paying per execution beats keeping a worker running. |
| Job queue `informes` | Decouples the API from PDF generation | Azure Storage Queue | — | The simplest queue that Functions can trigger from, in the storage account the Function already needs. Service Bus adds features we do not use (topics, sessions) at a higher price. |
| Results store | One document per student, partition key `/codigoClase` | Cosmos DB for NoSQL, serverless | — | Each result is a self-contained document with no joins. Serverless bills per request, so an idle month costs almost nothing. Azure SQL would add a schema and a minimum monthly cost for no benefit here. |
| Report store | One PDF per student, `informes/<id>.pdf` | Blob Storage (same account) | — | Files belong in object storage, not in the database. |
| Image build (CI) | Builds `src/api/Dockerfile`, pushes to our ACR, points App Service to the new tag | GitHub Actions + user-assigned managed identity with a federated credential (OIDC) | Event-driven (push to `main`) | `az acr build` (ACR Tasks) is blocked on Azure for Students, and not every member has Docker. OIDC means GitHub holds no Azure password at all. |

**Live deployment:** https://app-vocatio-34190.azurewebsites.net (counsellor panel: `/clase/1BACH-A`, failure demo: `/demo`), resource group `rg-vocatio-cloud`, region `italynorth` (our subscription's policy only allows Denmark East, Poland Central, Italy North, Belgium Central and Norway East).

**Partition key.** The counsellor's main query is "all students in my class", so the class code is the partition key: that query reads a single partition.

## 3. Azure ↔ AWS

| Component | Azure | AWS |
|---|---|---|
| API container | App Service (Linux container) | App Runner (or ECS on Fargate) |
| Image registry | Azure Container Registry | ECR |
| Report generator | Azure Functions, Flex Consumption | Lambda |
| Job queue | Storage Queue | SQS |
| PDFs | Blob Storage | S3 |
| Results | Cosmos DB serverless | DynamoDB on-demand |
| Identities and permissions | Managed identity + Azure RBAC + Cosmos DB data roles | IAM roles |
| Infrastructure as code | `az` CLI script (`infra/deploy.sh`) | AWS CLI script / CloudFormation |

## 4. Deploy and tear down

Requirements: Azure CLI (`az login` done), Docker running, Bash (Git Bash on Windows), and **Owner** on the subscription (the script assigns roles to the managed identity). The subscription must allow the region in `infra/config.sh` (`italynorth` by default).

```bash
git clone <this repo> && cd vocatio-cloud
az account show -o table                      # check the subscription
N=12345 bash infra/deploy.sh                  # N = any 5 digits; makes names globally unique
```

The script is idempotent: running it again updates what exists. At the end it prints the URLs. Without Docker (how we deployed, from Azure Cloud Shell): `SKIP_IMAGE=1 bash infra/deploy.sh`; the image is then built by GitHub Actions on every push to `src/api/` (`.github/workflows/build-api.yml`), or locally with `bash infra/push-image.sh`.

The script refuses to run if the active subscription is not *Azure for Students* (Cloud Shell defaulted to a university subscription the first time).

Check the system: `N=12345 bash infra/estado.sh` (PDFs generated, messages pending, messages in the poison queue).

Tear down everything:

```bash
N=12345 bash infra/destroy.sh                 # deletes the whole resource group
```

## 5. Cost

**Estimate.** Prices from the [Azure Retail Prices API](https://prices.azure.com/api/retail/prices) for region Italy North, pay-as-you-go, USD, checked on 12 December 2026. One month = 730 hours.

| Component | Size | Assumption | Price | USD / month |
|---|---|---|---|---|
| App Service | B1 Linux, 1 instance | on 24/7 (Always On) | $0.018 / hour | 13.14 |
| Container Registry | Basic | 1 image, well under the included storage | $0.1666 / day | 5.07 |
| Cosmos DB | Serverless | a few hundred writes and reads a month | per request unit consumed | ≈ 0 |
| Storage | Standard LRS | a few MB of PDFs, a few thousand queue operations | per GB and per 10,000 operations | ≈ 0 |
| Functions | Flex Consumption, 512 MB | far below the free grant (first 250,000 executions and 100,000 GB-s a month) | $0 inside the grant | 0 |
| **Total** | | | | **≈ 18.2** |

95% of the cost is fixed: the App Service plan and the registry are billed per hour and per day whether or not anyone uses the app. The usage-based services cost almost nothing at our volume.

**Actual spend.** Queried from the Cost Management API for `rg-vocatio-cloud` (actual cost, 1–12 December 2026, grouped by service), on 12 December 2026:

| Service | Actual cost (EUR) |
|---|---|
| Azure App Service | 4.30 |
| Container Registry | 1.66 |
| Storage | 0.04 |
| Azure Cosmos DB | 0.0004 |
| Functions | 0.00 |
| Bandwidth | 0.00 |
| **Total** | **6.00** |

![Cost Management output](docs/cost-management.png)

**Why it differs from the estimate.** The estimate is for a full month; the system ran for about 11 days, which at the list prices above is about $6.8, close to the €6.00 billed (our subscription is billed in euros, the price list is in US dollars). As expected, App Service and the registry are 99% of the spend, because they are billed per hour and per day whether or not anyone uses the app. The usage-based services stayed near zero even with the load test (400 requests, 100 PDFs): Cosmos DB cost less than one cent and Functions stayed inside the free grant. Cost Management data can lag by up to a day, so the last hours of 12 December may be missing.

## 6. Reliability

**Composite SLA of the main path** (submit questionnaire: App Service → Cosmos DB → Storage queue), using the figures in Microsoft's [SLA for Online Services](https://www.microsoft.com/licensing/docs/view/Service-Level-Agreements-SLA-for-Online-Services): App Service (Basic tier and above), Cosmos DB single-region account, and Storage LRS.

App Service 99.95% × Cosmos DB 99.99% × Storage 99.9% ≈ **99.84%**, about 70 minutes of possible downtime per month.

The PDF path is not on the main path: if the Function or Blob Storage is down, the student still gets their result and the PDF is produced when the service recovers (messages wait in the queue).

**Redundancy per data store**

| Store | Choice | Why |
|---|---|---|
| Cosmos DB | single region, no zone redundancy | test data, low budget; a second region would multiply the cost |
| Storage (queue + PDFs) | LRS (3 copies in one datacentre) | PDFs can be regenerated from Cosmos DB |

**Failed events.** If the Function raises an exception, the message goes back on the queue and is retried. After 5 attempts (`maxDequeueCount`, default) the host moves it to `informes-poison`, where it stays for inspection and stops blocking other messages. The PDF name is the result id, so a retry overwrites the same file instead of creating duplicates (the handler is idempotent). Demo: `/demo` sends a broken message; `infra/estado.sh` shows it in the poison queue.

## 7. Security

- **No secrets in the repository.** The API code contains no keys: it uses `DefaultAzureCredential` with its system-assigned managed identity. Its app settings contain only addresses (`COSMOS_ENDPOINT`, `STORAGE_ACCOUNT`, `QUEUE_NAME`).
- Cosmos DB is created with `--disable-local-auth`: keys do not work at all, only Entra ID identities.
- The one secret in the system is the Function's `AzureWebJobsStorage` connection string. It lives in the Function's app settings in Azure, never in the repo. Moving it to an identity-based connection is listed under limitations.
- `.gitignore` excludes `.env`, `local.settings.json`, keys and Terraform state.

| Identity | Role | Scope |
|---|---|---|
| API managed identity | AcrPull | the container registry |
| API managed identity | Storage Queue Data Contributor | the storage account |
| API managed identity | Storage Blob Data Reader | the storage account |
| API managed identity | Cosmos DB Built-in Data Contributor (Cosmos data role) | the Cosmos DB account |
| `id-github-vocatio` (GitHub Actions, via OIDC, only from `main` of this repo) | AcrPush | the container registry |
| `id-github-vocatio` | Website Contributor | the API web app only |
| Group members | Contributor | the resource group |
| Subscription owner (Diego Santos’s Azure for Students) | Owner | the subscription |

## 8. Scale

Load test run on 1 December 2026 from Azure Cloud Shell with `curl` in parallel (`xargs -P`), against the live app:

| Test | Concurrent clients | Throughput | Median latency | p95 latency | Errors |
|---|---|---|---|---|---|
| `GET /` × 300 | 10 | ~20 req/s | 0.50 s | 0.63 s | 0 |
| `GET /` × 300 | 30 | ~20 req/s | 1.50 s | 1.73 s | 0 |
| `GET /` × 300 | 60 | ~19 req/s | 3.16 s | 4.47 s | 0 |
| `POST /resultado` × 100 (Cosmos write + queue) | 30 | ~20 req/s | 1.46 s | 2.54 s | 0 |

**What saturates first: the App Service B1 plan** (1 vCPU, one instance). Throughput stays flat at about 20 requests/second however many clients we add; extra clients only wait longer (latency grows in proportion: 10 → 30 → 60 clients gives 0.5 → 1.5 → 3.2 s). Cosmos DB and the queue were not the limit: the same POST path also ran at ~20 req/s.

**The asynchronous part kept up:** the 100 submissions produced 100 queue messages, and all 100 PDFs were in Blob Storage within about a minute, with 0 messages left in the queue. A whole class finishing at once (30 students) is handled.

What we would do: scale out the plan (S1/P0v3 with CPU autoscale, 2+ instances, which also raises the SLA), or move the API to Container Apps, which scales on HTTP concurrency and down to zero between sessions.

## 9. Limitations

- The Function still connects to its storage account with a connection string (`AzureWebJobsStorage`). With another month: identity-based connection (Session 8), then disable shared-key access on the account.
- No user authentication: anyone who knows a class code can open that class panel, and `/demo/fallo` is public. A real deployment would need Entra ID sign-in for counsellors.
- One region, LRS storage, single App Service instance.
- B1 runs 24/7 although real usage is about one hour per class per month (one session).
- The GitHub federated credential is tied to this repository's numeric IDs; moving the repo means re-creating it (`GITHUB_SUBJECT` in `infra/config.sh`).
- The degree catalogue is an 18-degree sample (the real Vocatio uses 982), and all data is invented.
- The student page does not refresh by itself when the PDF is ready.
- No Application Insights: logs are only in the platform log stream.
- Infrastructure is an `az` script, not Terraform: it does not detect drift.

## 10. Team

| Member | Role | Main work |
|---|---|---|
| Guillermo Gámir | Azure owner / infrastructure | permissions, budget, `infra/` scripts, deployment |
| Carlos Alejandro | Container | API, Dockerfile, ACR, App Service, load test |
| Jaime Fernández | Function | report Function, poison-queue test |
| Enrique Grebler | Data and security | Cosmos DB, storage, identities and roles |
| Diego Santos | Numbers and presentation | diagram, cost, SLA, AWS mapping, slides, backup video |

## 11. AI acknowledgement

We acknowledge the use of Claude (Anthropic, https://claude.ai) to design, build and deploy this project. Specifically, Claude was used to:

- propose the architecture (container API, queue, event-driven Function, Cosmos DB, Blob Storage) from the project brief and the course sessions;
- write the code: the Node.js API and its scoring logic, the Dockerfile, the Python Function and PDF generator, the deployment scripts in `infra/` and the GitHub Actions workflow;
- deploy it: with our permission it operated Azure Cloud Shell and GitHub in a browser on our laptop, ran `infra/deploy.sh`, fixed the problems that came up (region policy, wrong default subscription, GitHub OIDC subject format) and ran the end-to-end, failure and load tests;
- draft this README, the presentation slides and a study guide of concepts and likely questions.

The prompts used include: "help us with this Cloud Computing final project, could it be done with Vocatio as the idea?" (with the project handout and all session slides attached), "explain it step by step as if we knew nothing", "do everything", "explain everything you have done, used and how it works", "explain what Azure, Docker, Cosmos DB and each part of our structure are", "what questions can the professor ask and how do we answer them", and requests to enable Always On, remove code comments and complete this report.

The output was used as follows: the team chose the idea, created and configured the Azure for Students subscription (region check, resource providers, resource group, permissions for each member, budget alert), reviewed the generated code and scripts, decided on changes (Always On, removing comments, public repository), tested the live application, recorded the backup video, studied how every component works and presented it ourselves. All numbers in this report (load test, PDFs generated, prices) come from runs and sources checked during the project.

Code reused from the course labs (github.com/fjsuarez/cloud-computing-labs): the Function `host.json`, and the deployment commands for App Service with ACR (Session 4), Flex Consumption (Session 7) and Cosmos DB with local auth disabled (Session 12).
