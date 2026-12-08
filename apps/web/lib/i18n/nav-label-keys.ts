// Maps each navigation href to its message key in ./messages, shared by the
// sidebar (lib/navigation.ts) and the top bar's route-based page title.
// Routes not listed here keep rendering their existing English label — a
// deliberate, visible fallback rather than a silent translation gap.
export const NAV_LABEL_KEYS: Record<string, string> = {
  "/": "nav.dashboard",
  "/patients": "nav.patients",
  "/clients": "nav.clients",
  "/schedule": "nav.schedule",
  "/records": "nav.records",
  "/lab-results": "nav.labInbox",
  "/lab-reports": "nav.labInbox",
  "/billing": "nav.billing",
  "/inventory": "nav.inventory",
  "/inbox": "nav.inbox",
  "/recalls": "nav.recalls",
  "/care-reminders": "nav.careReminders",
  "/migration-archive": "nav.importedHistory",
  "/whiteboard": "nav.whiteboard",
  "/agent": "nav.agent",
  "/controlled-substances": "nav.controlledSubstances",
  "/reports": "nav.reports",
  "/settings": "nav.settings",
  "/offline/field.html": "nav.fieldVisits",
  "/scribe": "nav.scribe",
};
