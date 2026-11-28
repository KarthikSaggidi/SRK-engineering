# SRK Document Desk

A Next.js administrative application for invoices, quotations, vehicle information / Form 22 drafts, payments, configurable document templates, and business records. PostgreSQL holds the source of truth. Monetary calculations use Decimal arithmetic and are repeated on the server. There are no demonstration transactions in the initial production database.

## Local installation

Prerequisites: Node.js 22 LTS, npm, PostgreSQL 16+, and Chromium installed by Playwright. Docker is optional for local development.

```sh
npm ci
cp .env.example .env
# Edit DATABASE_URL. Generate AUTH_SECRET with: openssl rand -hex 32
npx prisma generate
npm run db:migrate
npm run db:seed
npx playwright install chromium
npm run dev:setup
npm run dev
```

Open http://localhost:3000. `dev:setup` creates one development administrator only if no accounts exist. Its randomly generated credentials are written to `.local/admin-credentials.txt` with owner-only permissions, excluded from Git and Docker. Change the password through Settings → My profile. This command refuses to run with NODE_ENV=production. Base seeding installs business defaults and separate document templates; it creates no users or financial records.

Local development uses `.next-dev`; production builds use `.next`. These separate output directories prevent a production build from replacing the running development server's files. The pagination bundle is updated only when its content changes and is published atomically. Both cache directories are excluded from Git, Docker, formatting and linting.

For production, use the explicit initial administrator command instead:

```sh
npm run admin:setup
```

Supply `SRK_ADMIN_PASSWORD` securely through your shell or secret manager before interactive setup. Alternatively pipe a JSON object containing `email`, `name`, and `password` to the command through stdin. Passwords require at least 12 characters, uppercase, lowercase, and a digit, within bcrypt’s 72 UTF-8 byte limit. Do not put passwords in shell arguments, committed files, build arguments, or issue trackers. The setup command never logs the password.

## Configure before issuing documents

1. Settings → Business profile: legal identity, business name, address, state, GSTIN, PAN, contact information, logo, signature, and seal. Tax invoices require business GSTIN.
2. Settings → Customers / Products & services: enter reusable master records. CSV import accepts a `name` heading; product CSV also needs `sku`. Exported CSV headings are suitable for import. Imports are atomic and limited to 1,000 rows / 2 MB.
3. Settings → Tax configuration: add the rates applicable to your business. Rates are copied to document lines, preserving historical values.
4. Settings → Bank accounts, Terms & conditions, Custom fields: prepare document defaults. Uploads accept genuine PNG, JPEG, WebP, and passive PDFs, up to the configured limit.
5. Settings → Document numbering: invoices and quotations use independent plain sequential numbers (1, 2, 3…) with no prefix, year or padding. Form 22 uses its source invoice number. Receipts and credit notes retain configurable formats. Existing counters cannot move backwards.
6. Settings → Document templates: edit a separate collection for invoices, quotations, Form 22, receipts, and credits. Publish, then assign a default per type.

## Working with documents

The editor uses a resizable form / preview split on desktop and Edit / Preview tabs on mobile. Editable documents autosave after changes settle and a customer is selected; failed saves remain visible and can be retried. A version check rejects conflicting edits. Unsaved edits produce a navigation warning. A successful server autosave is recovered after refresh without storing customer details in browser local storage.

Review the saved document, then select Issue document. Invoice and quotation numbers are reserved automatically on first save and can be edited before issuance. Issuance runs in a serializable transaction, makes the saved number permanent, and freezes customer, business, items, taxes, bank details, template configuration, rendered HTML, and CSS. Subsequent master-data and template changes cannot rewrite the issued artifact. Internal notes, attachments, and custom fields configured as private are excluded from customer-facing output. Issued documents cannot return to draft or be deleted. Cancellation requires a reason and preserves history.

Send a quotation through Issue document, then mark it Accepted or Rejected. An accepted, unexpired quotation converts into a linked invoice draft. Concurrent / repeated conversion returns the same invoice and preserves the quotation. Review the invoice before issuance.

Payments can be allocated across issued invoices for one customer and one currency. Cross-currency allocation is rejected; the dashboard reports each currency separately without inventing exchange rates. Partial collections, multiple receipts, advances, audited reallocation, reversals, and refunds update balances from database records. Excess amounts require explicit confirmation as advance. Refunds release allocations when needed. Payment status and overdue status are derived; there is no manual “mark paid” shortcut. Credit notes are accessible from invoice actions; credits cannot exceed the outstanding balance. Refund or reallocate payments before crediting a fully paid invoice.

## Templates, preview, printing and PDFs

The three-panel template builder offers a block palette, sortable canvas, and page / selected-block properties. Drag with a pointer, or focus a drag handle and use Space / arrow keys / Space. Edit text, controlled variables, fonts, colors, alignment, spacing, paper size, orientation, table-column visibility, and footer. Undo / redo retains up to 50 revisions during editing. Publish to create a version; restore a published version as a new draft. Imports are validated JSON and never import regulatory verification or execute HTML / JavaScript.

Examples of controlled bindings: `{{company.name}}`, `{{customer.name}}`, `{{document.number}}`, `{{document.date}}`, `{{vehicle.chassis}}`, `{{customFields.key}}`. Text is escaped; unknown variables resolve to empty text. Required blocks are checked at publication. There is no arbitrary code, external URL fetch, or local-file binding.

Live previews use the shared HTML renderer, without creating PDFs on keystrokes. The Print button opens a dedicated authenticated page. Ctrl/Cmd+P and the browser Print menu use full-size document pages directly under the page body, so the editor, validation banners, controls and scaled iframe are excluded. Cancelling the browser print dialog leaves the application usable. Playwright Chromium creates A4 / A5 / Letter / Legal PDFs with repeated table headers, row break protection, explicit page-break blocks, and page numbering. Only the bundled trusted pagination code runs in its isolated page; templates cannot supply executable code, and all network requests are blocked. Embedded, validated image data supports business assets and UPI QR codes.

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` only when supplying a managed compatible Chromium installation. Docker includes the bundled browser and Linux dependencies. PDF concurrency is limited per process to bound memory use.

The browser font policy permits same-origin and embedded data fonts so reference templates use the same bundled typefaces in editor previews, browser printing and generated PDFs. Browser tests verify loaded reference fonts and reject runtime, hydration and content-policy rendering errors.

## Authentication and permissions

Auth.js (NextAuth 4 stable), bcrypt cost 12, encrypted JWT cookies, eight-hour sessions, and current database account state protect the application. Cookies are HTTP-only and secure in production. Password changes, account deactivation, and permission changes invalidate prior sessions through a session version. Roles are Super Admin, Admin, Accountant, and Viewer, with additional granular grants. Form 22 issuance has its own permission. All route mutations enforce authorization and same-origin checks; Auth.js handles its own CSRF tokens.

Forgot / reset password requires working SMTP. TLS is required by default; set `SMTP_REQUIRE_TLS=false` only for a trusted development mail capture service. Reset tokens are random, stored only as hashes, expire after 30 minutes, and are single-use. Unconfigured SMTP does not expose an account’s existence; configure it before enabling production users. Login and reset attempts are rate limited in PostgreSQL; add reverse-proxy IP limits to prevent distributed account attacks. Settings → Users manages activation, roles, and additional permissions. The final active Super Admin cannot be removed by the user workflow.

## Form 22 production gate

The initial Form 22 layout is an **unverified vehicle information worksheet**, not a roadworthiness certificate. No regulatory declarations are fabricated. Official reference: [Parivahan Form 22](https://parivahan.gov.in/parivahan/sites/default/files/DownloadForm/cmvr/FORM-22.pdf). A URL alone does not establish that a template satisfies current requirements or is suitable for a particular vehicle category.

An authorized manufacturer and independent regulatory reviewer must supply and review the exact applicable layout, mandatory fields, declarations, category variants, signatures, and supporting authorization. A Super Admin with Form 22 permission can record the official government source, reviewer, authorization reference, approved declarations, and SHA-256 of the reviewed layout through Regulatory review. Verification locks that exact template. Changes require a new unverified duplicate and fresh review.

The operator must separately set `FORM22_ISSUANCE_ENABLED=true` on the server only after that process. Even then the server checks the permission, published verified template, required identifiers, manufacturer, and signatory. Unique issued chassis and engine indexes prevent duplicate active certificates. Keep issuance disabled until independent approval is complete. Generation alone never establishes statutory compliance.

## Environment

| Variable                                                  | Purpose                                                                 |
| --------------------------------------------------------- | ----------------------------------------------------------------------- |
| DATABASE_URL                                              | PostgreSQL connection, credentials URL-encoded                          |
| AUTH_SECRET                                               | At least 32 random characters; use 32 random bytes encoded as hex       |
| APP_URL, NEXTAUTH_URL, AUTH_URL                           | Same canonical URL; HTTPS in production                                 |
| POSTGRES_PASSWORD                                         | Restricted application database password; use random hex                |
| POSTGRES_ADMIN_PASSWORD                                   | Separate bootstrap password, available only to the PostgreSQL container |
| STORAGE_PROVIDER                                          | `local` or `s3`                                                         |
| STORAGE_LOCAL_PATH                                        | Private local upload directory, outside public/                         |
| STORAGE_BUCKET, STORAGE_ENDPOINT, STORAGE_REGION          | S3-compatible bucket configuration                                      |
| STORAGE_ACCESS_KEY, STORAGE_SECRET_KEY                    | Restricted bucket credentials                                           |
| UPLOAD_MAX_SIZE                                           | Upload bytes; default 10485760                                          |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM | Password-reset mail delivery                                            |
| FORM22_ISSUANCE_ENABLED                                   | `false` until independent statutory approval                            |
| PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH                       | Optional managed Chromium binary                                        |
| BACKUP_DIRECTORY                                          | Private backup destination for scripts                                  |

Secrets belong in environment configuration or a secret manager. `.env.example` contains placeholders only. Never reuse local development credentials or test secrets in production.

## Production Docker / VPS deployment

Use a Linux VPS with Node-compatible Docker, Docker Compose, at least 2 GB RAM (4 GB recommended for concurrent PDFs), private PostgreSQL storage, and a configured HTTPS domain. Allow at least 15 GB of free space for an initial Docker build, or build on a separate CI machine. The runtime includes Chromium. Fill `.env`, replacing all placeholders, and set canonical URLs to your HTTPS domain.

```sh
docker compose build
docker compose up -d
# Create your initial administrator using stdin or a securely supplied environment password:
docker compose exec -T app npm run admin:setup
# Review health and startup logs:
docker compose ps
docker compose logs --tail=100 app
```

The entrypoint validates production configuration, deploys Prisma migrations, seeds base templates idempotently, and starts Next.js standalone as a non-root user. Database and private uploads use persistent named volumes. PostgreSQL is not published on the host network. The app binds to host loopback only. A first-start initialization script creates a non-superuser application role; the PostgreSQL bootstrap administrator password is never passed to the app container. Initialization scripts run only for a fresh database volume; existing installations must provision the restricted runtime role separately. JSON logs rotate at 10 MB × 3 per service. Do not use `docker compose down -v` on a production installation.

Install `deploy/nginx.conf` after replacing the example domain and obtaining certificates through your chosen ACME / certbot workflow. Test with `nginx -t`, then reload. The example redirects HTTP, enables TLS 1.2/1.3 and HSTS, forwards canonical host / protocol headers, and limits authentication requests. Keep the operating system and certificate renewal service maintained. Restrict incoming ports to HTTPS and approved SSH sources. Back up before applying upgrades or migrations.

For a non-Docker deployment:

```sh
npm ci
npx prisma generate
npm run db:migrate
npm run db:seed
npx playwright install --with-deps chromium
npm run build
npm start
```

Run with a process supervisor, NODE_ENV=production, HTTPS reverse proxy, private upload directory, rotated logs, and a database role restricted to the application database. Use a separate privileged migration account when operating under stricter database policies. The application never needs PostgreSQL superuser privileges.

## Scheduled notifications

Run `npm run notify` every 15–60 minutes from a trusted cron / systemd timer with the same environment as the application. With Docker, schedule `docker compose exec -T app npm run notify`. This checks overdue / upcoming invoice dates and expiring quotations, honors notification preferences, and deduplicates events per user and document deadline. Payment and template events create notifications immediately. The task also removes expired reset tokens and rate-limit buckets. No public cron endpoint or publicly accessible secret is required.

## Storage, backups and restores

Local storage is private and served only by authenticated download endpoints. For S3, enable block-public-access, bucket encryption, object versioning, a restricted service identity, and offsite replication / lifecycle retention. The application uses content-addressed object keys and server-side encryption. Never expose a public bucket or mount uploads under public/.

Storage compression is automatic and uses free local libraries. Generated PDFs use lossless object-stream compression and retain the smaller result; text, fonts, page geometry and print quality are preserved. PDFs are generated on demand rather than saved as another copy of each document. Issued document snapshots, credit notes and payment receipt snapshots use versioned Brotli archives with SHA-256 verification, transparent decoding and a bounded expanded size. Legacy uncompressed records remain readable. Searchable business fields remain ordinary PostgreSQL columns/JSON, with PostgreSQL's native TOAST compression for large values.

Uploaded PDFs and images are stored with lossless Brotli compression when it saves space; small or already compressed files retain their original bytes. Identical uploads share one physical object while retaining separate names, IDs and owners. Downloads and WhatsApp attachments are reconstructed byte for byte, including any signatures in uploaded PDFs. Original and stored byte counts are recorded. Internal business-image PNG encoding also uses maximum lossless compression.

To compact existing storage, preview the savings and then apply:

```sh
npm run storage:compact
npm run storage:compact -- --apply
```

Apply creates a restorable compressed database/local-files backup before making changes. Run with PostgreSQL client tools and the table-owner maintenance credentials during a maintenance window. Historical snapshots are verified by decoding before their storage encoding changes; document numbers, financial fields, versions and timestamps are preserved. Brief exclusive table locks isolate each historical document/receipt rewrite, and its history trigger is restored within the same transaction, including on rollback. Concurrent changes are checked before updating. Running the command again is safe. Existing local uploads are compacted and old files are removed only after their references move. Existing remote S3 objects are skipped because they require a separately verified bucket backup; new S3 uploads use compression and duplicate prevention automatically.

Run `scripts/backup.sh` with DATABASE_URL and storage environment exported. It writes a PostgreSQL custom-format dump, private local upload archive, and SHA-256 manifest under BACKUP_DIRECTORY with restrictive permissions. For a consistent database-plus-files backup, pause document and upload writes during the snapshot or coordinate a filesystem / volume snapshot. Copy encrypted backups to a separate failure domain. Suggested policy: retain 7 daily, 4 weekly and 12 monthly backups, adjusting for your business requirements. Cleanup is an operator responsibility; the script deliberately never deletes backups automatically.

For Docker named volumes, run the backup script in an operations container that has PostgreSQL client tools and the uploads volume mounted, or take a coordinated volume snapshot with `pg_dump`. An S3 deployment requires separate versioned bucket backup / replication; a database dump alone cannot restore uploaded files.

Restore into a fresh isolated environment first. Stop application writes, verify destination credentials, then:

```sh
RESTORE_CONFIRMED=yes scripts/restore.sh /private/backups/20260101T000000Z
```

The explicit flag is required because restore replaces destination records. The script verifies checksums and restores database and local uploads. Reconcile S3 objects separately. Test login, row counts, invoice balances, historical PDFs, attachments, and audit history before reopening access. Perform and record a restore rehearsal regularly.

## Architecture

- `src/app`: App Router pages, protected admin layout, REST route handlers, authenticated print pages.
- `src/services`: transactional document, payment, template, master, account, dashboard and settings logic.
- `src/lib`: Prisma, authorization, Decimal calculations, controlled renderer, PDF, storage, formatting, CSV and errors.
- `src/schemas`: Zod validation; posted monetary amounts use two decimal places.
- `src/components`: reusable administrative UI, document editor / preview and template builder.
- `prisma/migrations`: schema and database integrity guards, unique default / vehicle indexes, append-only audit and immutable historical records.
- `tests`: unit, isolated PostgreSQL integration, and production-server Chromium browser tests.

The API returns `{data: ...}` on success and `{error:{message,fields?}}` on failure. Collection endpoints paginate and filter server-side; CSV export traverses all matching pages. Audit records capture identity, action, entity, timestamp, sensitive-operation reasons and relevant changes without passwords or tokens. Use API paths under `/api/invoices`, `/api/quotations`, `/api/form22`, `/api/payments`, `/api/credit-notes`, `/api/customers`, `/api/products`, `/api/templates`, `/api/settings`, `/api/users`, `/api/search`, `/api/notifications`, `/api/uploads`, `/api/audit-logs`, `/api/exports`, and `/api/account`.

## Validation

```sh
npm run typecheck
npm run lint
npm test
npm run test:integration
npm run build
npm run test:e2e
npm audit
npm run format:check
```

Integration and browser runners create randomly named `srk_test_*` PostgreSQL schemas, migrate them, and drop only those schemas afterward. They never insert test transactions into the live application schema. The database account running tests needs schema creation rights. Browser tests require the production build and Chromium. On failure inspect `playwright-report/`, `test-results/`, and retained traces. CI uses an isolated PostgreSQL service.

## Operational boundaries

Business tax applicability, GST return / e-invoice / e-way bill submission, payment gateway settlement, and vehicle regulatory approval require business-specific external systems and professional review. The application records collections; it does not initiate bank transfers or process card numbers. Keep bank credentials and card data out of notes and attachments.

The live preview paginates HTML in an isolated frame using Paged.js, with zoom and page navigation. The same pagination engine prepares browser printing and PDF pages, including repeated table headers. Validate your longest addresses, descriptions, and vehicle-specific layouts through Print / PDF before publishing a business template. Template editing is a controlled flowing block layout rather than a free-position desktop publishing canvas. Uploaded PDFs are attachments, not arbitrary executable template sources. Indian-style numbering, configurable fiscal-year boundaries, localized date formatting, and two-decimal document calculations are supported.

Production release still requires your actual business data, SMTP / storage credentials, canonical HTTPS domain, backup retention / restore rehearsal, and independent Form 22 review. No application build can supply those external approvals or credentials.

## WhatsApp connection, chat, and bill sharing

Open **WhatsApp** from the main sidebar (or the WhatsApp icon in the header). Administrators can link or disconnect the company account. Accountants can use the company inbox and share documents; viewers cannot access WhatsApp. Additional grants are available under Users & permissions.

The optional service uses [whatsapp-web.js](https://docs.wwebjs.dev/), an **unofficial WhatsApp Web integration**, not Meta Cloud API. WhatsApp can change compatibility or restrict linked accounts. For a business that requires an officially supported API, use a Meta-approved provider instead. No messages are sent automatically; users choose the recipient and press Send.

For local development:

1. Generate a separate random `WHATSAPP_BRIDGE_TOKEN` of at least 32 characters and place it in `.env` for both processes. Set `WHATSAPP_BRIDGE_URL=http://127.0.0.1:3010`.
2. Run `npm run whatsapp:setup` once, then `npm run whatsapp:start` in a separate terminal. This reuses the project's Playwright Chromium installation. Restart the app after changing environment variables if necessary.
3. On the WhatsApp page, choose **Connect WhatsApp** and follow the QR instructions. Keep the service running to synchronize and send messages.

For Docker, use `docker compose -f docker-compose.yml -f docker-compose.whatsapp.yml --profile whatsapp up -d --build`. The app reaches the service on the private Compose network; port 3010 is not published. Use the same strong token. Optional `WHATSAPP_DOCKER_BRIDGE_URL` overrides the internal service URL for an externally managed private bridge. The bridge runs as a non-root user. Its dedicated Chromium process disables Chromium's sandbox inside the container; the container and private network are the isolation boundary.

The persistent `whatsapp-session` volume (local: `.local/whatsapp`) contains linked-device credentials and send journals. Keep it private, encrypt backups, and never commit or publish it. It is separate from the main uploads backup; include it in an encrypted operational backup if session continuity is required. Disconnecting logs the device out. After a service restart, click Connect to restore the saved session. Run one service instance per session volume.

Invoices and quotations have **Share** actions in the editor and row menu. Select multiple rows to share their PDFs together; selections can span list pages and filters. Share up to 10 attachments, 10 MB each and 25 MB combined, to one explicitly chosen recipient per send. Enter the full international phone number including country code. Drafts require confirmation and retain their DRAFT marking; cancelled documents cannot be shared. Issued PDFs use the frozen document snapshot.

The inbox supports recent individual chats, text, PDF/PNG/JPEG/WebP attachments and downloads. It shows up to 100 conversations and the latest 50 messages in a selected chat; this is not a separate permanent archive of all WhatsApp history. Everyone with WhatsApp permission can access the company inbox. Grant it only to staff authorized for that account. Sending attachments requires upload/create permission; document sharing additionally requires export permission.

Send keys and confirmed message IDs are recorded by the private service before and during delivery. After a timeout or disconnect, the interface offers a status check and does **not** automatically resend. An uncertain result must be checked in the WhatsApp conversation before starting a new send. This prevents automatic duplicates but cannot guarantee delivery or exactly-once behavior across an external network. The audit log records requests and outcomes without storing message bodies or QR secrets.

## GST and non-GST invoices

Use **GST treatment** in an invoice or quotation draft. GST uses the configured product/charge tax rates. Non-GST excludes GST and cess from every line and charge, labels the invoice **Non-GST Invoice**, and hides tax fields and tax columns. Saved product rates are retained so switching back restores GST calculations. Old records without a GST-treatment field retain their previous GST behavior. Issued records and their original PDFs remain immutable. Choose the treatment appropriate for your business; the application does not decide tax eligibility.

## SRK reference quotation

The **SRK Engineering Works · Reference quotation** template reproduces the supplied bordered Letter-size document as a quotation. New quotations using this template show **GST treatment**, **To address**, **Purpose / description**, and **Amount (before GST)**. The first address line becomes the customer name; the recipient is created or reused when the document is saved. Date, HSN, place of supply, vehicle identifiers, WhatsApp phone, notes and terms remain available in the optional details section. GST, paise, totals and amount in words are calculated from the entered amount.

For a fresh installation, run `npm run template:srk` after database seeding. The command installs the published reference template and makes it the quotation default, keeps the standard template available, and fills only missing business fields from the supplied SRK reference when the configured business name matches. It writes an owner-only settings backup under `.local/` and records the changes in the audit log. Existing populated business fields and issued snapshots are preserved. The default 18% GST and HSN come from the reference and can be changed in the quotation's optional details.

The reference layout has fixed geometry; its template preview explains where to edit the quotation and company details. It embeds Carlito and Tinos fonts for consistent preview/PDF output. Their licenses are included in `src/assets/quotation-fonts/`. The sample in `output/pdf/srk-quotation-template.pdf` has no status watermark and creates no financial record.

## SRK reference invoice

Run `npm run template:srk-invoice` to install **SRK Engineering Works · Reference invoice** as the invoice default. The command creates a private settings/template backup and an audit entry, while retaining the standard invoice template and all issued snapshots.

The invoice editor puts **Invoice number**, **GST treatment**, **To address**, **Purpose / description**, **Amount (before GST)**, **Chassis number**, and **Engine number** in the main form. Customer GSTIN is optional. Date, tax rate, HSN, place of supply, contact phone and terms remain editable in the optional section. A typed recipient is saved automatically. The sample's default GST rate is 18%; amounts, tax and words are computed rather than copied from the reference.

The invoice layout uses the supplied serif typography, recipient/GSTIN area, rupees/paise columns, aligned tax and total rows, vehicle lines and footer arrangement. Preview, PDF and print share the same embedded fonts and pagination. Issued documents freeze their original content and layout. `output/pdf/srk-invoice-template.pdf` is a reference example only; creating it does not issue or save an invoice.

Invoice numbering and tax controls: the main invoice form shows the automatic number and an **Edit number** action. Manual numbers must be unique; **Use automatic number** reserves a fresh number when the document is saved. Issued numbers remain locked. Invoice numbers shown before the first save are suggestions and are confirmed transactionally on save; abandoned reservations are not automatically reused. The main GST selector adds and shows CGST/SGST or IGST for GST invoices. Non-GST removes tax from the total and hides tax amounts in the form, preview and print.

## Document pages, footers and file names

Invoices, quotations and Form 22 share a pagination footer with a visible record range, rows per page, numbered pages, First / Previous / Next / Last controls and disabled boundary buttons. Printed invoice and quotation footers use separate terms and signature columns with a page counter. Draft status labels and watermarks are removed from customer-facing previews, printouts and controls; editable records display Saved in the interface. Internal lifecycle protections remain in place. Existing issued document numbers and frozen layouts remain unchanged.

PDF downloads, WhatsApp attachments and browser print titles use these names:

| Document                         | Example filename               |
| -------------------------------- | ------------------------------ |
| Invoice                          | `21-SRK ENGINEERING WORKS.pdf` |
| Quotation dated 27 November 2026 | `27-11-2026 - quotation.pdf`   |
| Form 22 from invoice 21          | `21- FORM 22A.pdf`             |

For Form 22, select **Create Form 22**, search for and select an invoice, then choose **Create & save Form 22**. The form immediately saves the invoice's customer, purpose, amount data, chassis and engine details, and shows a link to its source. Repeating creation opens the same form. Changes to an editable invoice synchronize its saved form; additional manufacturer and vehicle details can be completed in the form. Copied customer and vehicle identifiers follow the source invoice. Cancelled invoices are excluded, and linked invoices cannot be deleted while the form exists. Certificate issuance retains its existing authorization and template checks.

## SRK Form 22 A from an invoice

Run `npm run template:srk-form22` to install the supplied A4 Form 22 A layout as the default. It reproduces the title, body-work description, chassis and engine numbers, received/delivery sentences, business name and signatory area from the reference. The purpose includes both invoice item names and descriptions, so the vehicle specification is retained. The form uses the issuer identity frozen with an issued invoice. Existing certificate issuance permissions, verification and authorization controls remain in place; installing the reference does not mark it independently verified.

Enter **Vehicle received date** on the invoice. **Vehicle delivery date** is optional and defaults to the invoice date. The delivery date is also the date shown on Form 22 A. These handover dates can be recorded after invoice issuance using **Save vehicle dates**, with an audit entry and without rewriting the frozen invoice PDF. Received dates after the effective delivery date are rejected.

Choose **Create Form 22**, select the invoice, review the copied details and choose **Create & save Form 22**. Missing purpose, chassis, engine/motor or received date prevents reference-form generation. The application never substitutes today's date for a missing received date. Use **Refresh from invoice** on an existing saved form to regenerate its details and apply the current default layout, retaining the same form link. Source-invoice changes synchronize editable forms. Printed reference forms exclude the generic customer/amount worksheet blocks and keep the requested invoice-based filename.

Row action menus remain visible outside table scroll boundaries. The shared table area keeps enough height for short lists on document, payment and settings pages; action menus open above or below the trigger according to available screen space and scroll within the viewport when necessary. Arrow keys, Home/End, Escape and outside-click dismissal are supported.
