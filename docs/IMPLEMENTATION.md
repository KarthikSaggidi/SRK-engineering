# Implementation and verification checklist

- [x] Next.js, PostgreSQL / Prisma schema, authentication and permission foundations
- [x] Database migrations and integrity constraints
- [x] Document lists, editor, preview, print and PDF
- [x] Invoice issuance, cancellation and credit notes
- [x] Quotations and conversion
- [x] Form 22 drafts and protected issuance configuration
- [x] Payments, allocations, reversals and refunds
- [x] Settings, masters, users, templates and versions
- [x] Dashboard, search, notifications, uploads and audit history
- [x] Security review and dependency audit
- [x] Automated unit / integration / browser tests, production build and desktop / mobile visual verification
- [x] Docker, Nginx, backups and operations documentation

External production inputs: business identity and tax configuration; SMTP; production database and storage credentials; HTTPS domain; independently reviewed Form 22 layout and manufacturer authorization. Never manufacture these inputs.

Production operations are configuration-dependent: no public deployment, SMTP delivery or external S3 account has been claimed as verified without credentials. Form 22 issuance remains disabled pending independent statutory review.

27 November update: independent main/settings navigation scrolling; persisted GST/non-GST invoice calculations and PDFs; single/multiple invoice and quotation PDF sharing; private QR-linked WhatsApp service with recent chats, attachment uploads/downloads, role controls and durable send-status checks; back links for lists, settings, payments and document editors. The local service is configured; the operator must scan their own account before real delivery can be verified.

SRK reference quotation: installed the supplied bordered Letter-size design as the quotation default, added the To address / purpose / amount form with automatic recipient resolution, retained optional GST and vehicle details, and verified the generated sample PDF visually.

SRK reference invoice: added a separate serif invoice template matching the supplied image, with To address, purpose, amount, engine and chassis in the main form, optional customer GSTIN, automatic recipient saving, and verified shared preview/PDF/print pagination.

Invoice print and numbering update: native Ctrl/Cmd+P and the print page use full-size paginated document pages, excluding editor controls and validation banners. Preview startup recovers if the iframe loads before React hydration. New invoice drafts reserve unique automatic numbers on save; draft numbers can be edited with duplicate protection, and issuance keeps the saved number. GST treatment is visible in the main reference form; Non-GST removes tax rows and amounts from totals and printed output. SGST, CGST, grand-total rupees and paise align in their respective columns.

Document workflow update: aligned invoice and quotation terms/signature footers with printed page counters; removed draft labels and watermarks; shared list pagination with ranges, page sizes, page numbers and boundary controls; separate plain numeric invoice/quotation sequences with duplicate protection; invoice-linked Form 22 creation, automatic save, idempotency and synchronization; requested PDF names shared by downloads, print titles and WhatsApp. Applied the additive invoice-link and per-kind number-uniqueness migration to the local database. Historical issued records remain frozen.

Form 22 A reference update: added the supplied A4 layout and full item-name/description mapping; invoice-owned received and delivery dates, validation and audited post-issuance entry; source-invoice issuer identity; required-field checks before generation/export; same-record regeneration via Refresh from invoice; and tests using the supplied invoice 61 identifiers and a different second invoice. The date-column migration and local reference default were installed. No sample financial records were created in the application database.

Table action visibility update: shared table areas retain a 420-pixel desktop minimum height (340 pixels on phones), while longer tables grow with their rows. Invoice, quotation, Form 22 and payment actions use a shared top-layer popover that escapes table/panel clipping, fits the viewport and supports keyboard navigation. Share and payment dialogs retain their existing behavior.

Storage compression update: versioned, checksummed Brotli archives compact frozen document/credit snapshots and payment receipts; all document previews, PDFs, source-invoice reads and mutation responses decode transparently. Generated PDFs use lossless object streams only when smaller. Upload metadata tracks original/stored size, encoding and digest; content-addressed objects deduplicate bytes while keeping separate ownership records. Local publication is atomic, S3 writes are conditional, downloads retain exact original bytes, and existing files remain readable. A backup-first maintenance command previews or compacts existing records with byte-for-byte archive verification, optimistic update checks and transactional isolation of historical rewrites. Legacy S3 object rewriting is deliberately skipped. Backups use level-9 database/gzip compression. A bounded jitter on existing transaction retries improves concurrent document creation.

Local rendering update: allow the bundled data fonts through the browser CSP, isolate `.next-dev` from production `.next` output, and publish pagination assets atomically only when their content changes. Reference-template tests require loaded fonts in the preview iframe and native print document; every browser test now rejects unhandled runtime, hydration and CSP errors. Live desktop/mobile previews were inspected, and localhost remained usable across nine reloads during a production build. The obsolete development cache was cleared after switching the active server to its isolated directory.
