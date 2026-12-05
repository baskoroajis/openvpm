# Kreloses feature comparison

Kreloses is a cloud-based clinic management system marketed across veterinary,
dental, physiotherapy, and chiropractic practices, mostly in Malaysia and
Indonesia (founded 2018, Petaling Jaya, Malaysia; ~34 employees). This note
captures its publicly described feature set and compares it against what
OpenVPM ships today, so contributors can see where OpenVPM already matches,
exceeds, or still lags a commercial incumbent.

Sources: Kreloses's own site (kreloses.com — home, `/vet`, `/home/price`,
`/home/demo`, `/blog`), one third-party review of unclear affiliation
([vetsoftwaremalaysia.com](https://vetsoftwaremalaysia.com/kreloses-review)),
one competitor comparison ([medicalmet.com](https://medicalmet.com/kreloses-vs-medicalmet/)),
and one M&A directory entry ([inven.ai](https://www.inven.ai/company-lists/top-23-veterinary-practice-management-software-companies)).
None of these are independent benchmarks — Kreloses has no listing on
Capterra, G2, or Software Advice, no app-store presence, and no public docs
site. Treat specifics as vendor-reported unless noted otherwise.

_Last reviewed: December 5, 2026._

## Kreloses's feature set, as described publicly

**Patients & records**
- Owner record covering multiple pets; pet ownership transfer without losing history
- Multi-vet collaboration on one patient profile (notes/treatments/updates stack under one timeline)
- Per-species, per-condition treatment templates (e.g. Parvo protocol, orthopedic cases)
- Treatment plans and inpatient case tracking
- Attachments per patient: lab reports, photos, X-rays, ultrasound images, referral letters (previewable)
- Vaccine reminders and prescription/drug management tied to the record

**Scheduling**
- Calendar for staff, cages, and rooms (not just doctor); double-booking prevention
- Walk-in and appointment-based visits; house calls
- Online booking link embeddable on a clinic's own website
- Automatic reminders: email (free), SMS (paid credits), WhatsApp (built-in templates, sent one by one)

**Client communication**
- Built-in client inbox / live chat (via a sub-product called "Sweetpew", vendor-reported, not detailed on the main site)

**Billing & inventory**
- Invoices, quotes, deposits, refunds, credits
- Pet-transfer billing
- Inventory built for vet dosing — dispenses down to 0.01 ml or a quarter tablet
- Medications linked directly to the visit they're dispensed for (auto stock deduction)
- Controlled-drug tracking
- Stock forecasting

**Staff & operations**
- Role-based permissions (e.g. front desk can't see medical records; vets limited to own cases)
- Login-hour restrictions
- Staff leave and commission tracking (reviewer-reported; not corroborated on the vendor site)
- Multi-branch support with built-in reporting
- Audit trails (reviewer-reported)

**Integrations & compliance**
- Zoetis analyzer integration — lab results flow into the patient record automatically
- Malaysia LHDN e-Invoicing / MyInvois compliance
- Indonesia SATUSEHAT (Ministry of Health) compliance

**Platform**
- Pure browser app — desktop, tablet, phone; no install
- AWS-hosted, encrypted, daily backups
- Free full-database export at any time
- One-time paid data migration from Excel or other systems
- "Kreloses Academy" how-to videos, human support centre, paid formal training

**Pricing & access**
- No published price list — a calculator (country, industry, branches, staff) returns a monthly price billed annually
- No free trial; access is demo-request only
- No native mobile app (browser-only); no offline mode (cloud-only)

**Reported weaknesses (per a competitor comparison, read skeptically)**
- No AI-assisted treatment notes
- Basic queue system (no TV/display queue)
- No patient loyalty program
- No marketing-automation WhatsApp (chat only, not campaigns)
- No native mobile app, confirmed by two independent sources

## Comparison with OpenVPM

| Area | Kreloses | OpenVPM |
|---|---|---|
| Patients, clients, scheduling, SOAP records, billing/invoicing, inventory, controlled-substance records, reporting, client portal | ✅ Shipped | ✅ **Shipped** |
| Room/doctor conflict detection in scheduling | ✅ (rooms + cages) | ✅ **Shipped** (doctor _and_ room) |
| Online booking from clinic website | ✅ | ✅ **Shipped** (client portal + public booking page) |
| Appointment & vaccination reminders | ✅ (email, SMS, WhatsApp) | ✅ **Shipped** (email/SMS workflows; **no WhatsApp channel**) |
| Weight-based drug dosing, vitals, treatment plans | Partial (template-based) | ✅ **Shipped**, plus attributable closeout linking clinical → charges → checkout |
| Wellness plans / recurring billing | Not described | ✅ **Shipped** |
| Public REST API + scoped API keys | Not described (closed platform) | ✅ **Shipped** — differentiator |
| AI agent / tool layer | Reported "not available" | ✅ **Shipped** — differentiator |
| Reviewed CSV import + JSON export | One-time paid migration service (no self-serve) | ✅ **Shipped**, self-serve |
| Account security (TOTP MFA, recovery codes, session revocation) | Not described | ✅ **Shipped** |
| Offline-capable charting | None (cloud-only, by reviewer's account) | 🧪 Controlled pilot (opt-in, default-off) |
| Native mobile app | ❌ None (two sources confirm) | Browser-based (same as Kreloses); offline-capable mobile use is on the roadmap's "Later" |
| Free trial / self-serve signup | ❌ None, demo-gated | Open source — self-hostable, no gate |
| Lab integration (Zoetis) | ✅ Shipped | 🌅 **Later** (Zoetis/IDEXX/Antech order + auto-result matching) |
| Multi-location operations | ✅ (multi-branch reporting) | 🌅 **Later** |
| Localization / regional tax compliance (e.g. LHDN, SATUSEHAT) | ✅ Shipped for Malaysia/Indonesia | 🌅 **Later** (general localization) |
| **WhatsApp as a reminder/chat channel** | ✅ Shipped | ❌ Not on roadmap |
| **Pet ownership transfer** (reassign owner, keep history) | ✅ Shipped | ❌ Not explicit in current patient model |
| **Quotes, deposits, credits/refunds** as first-class billing objects | ✅ Shipped | ❌ Invoicing/billing shipped; these specific objects aren't called out |
| **Staff leave & commission tracking** | Reviewer-reported | ❌ Not on roadmap |
| **Per-condition treatment templates/protocol presets** | ✅ Shipped | ❌ SOAP is free-form; no protocol-preset layer |
| Client loyalty / points program | ❌ Not available (per competitor) | ❌ Not on roadmap either |
| AI-assisted treatment notes | ❌ Not available (per competitor) | Agent layer exists; not scoped to note drafting specifically |

## Net read

OpenVPM's shipped core already covers or exceeds Kreloses on the fundamentals,
and clearly leads on the things Kreloses has no public answer for: an open
REST API, an agent/tool layer, self-serve CSV import/export, and account
security controls. Kreloses's real edges are narrower than the marketing
suggests — they amount to five concrete, addressable items: a WhatsApp
channel, pet-ownership transfer, first-class quotes/deposits/credits, staff
leave/commission tracking, and protocol-preset treatment templates. None of
these require new integrations or large design work; they're reasonable
candidates for the roadmap's "Next" or "Later" sections.
