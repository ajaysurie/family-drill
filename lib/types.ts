export type HouseholdAgreement = {
  id: string;
  organizerName: string;
  termsVersion: string;
  status: "draft" | "active";
  activatedAt?: string;
  timeZone?: string;
};

export type StoppedBy = "member" | "organizer";
export type Member = { id: string; name: string; email: string; householdId: string; receivingDrills?: boolean; stoppedBy?: StoppedBy | null; relationship?: string | null; agreedAt?: string | null; agreedVia?: string | null };
export type Attempt = { id: string; memberId: string; scenarioId: string; drillToken: string; createdAt: string; scheduledFor?: string; providerMessageId?: string | null };
export type DrillEvent = {
  id: string;
  attemptId: string;
  type: DrillEventType;
  occurredAt: string;
  summary: string;
};
export type DrillEventType = "drill.sent" | "drill.revealed" | "lure.engaged" | "credentials.submitted" | "drill.reported" | "drill.cancelled" | "drill.failed";
export type Clue = { label: string; detail: string };
export type Scenario = {
  id: string;
  category: ScenarioCategory;
  layoutId: "cta-hero" | "security-banner" | "receipt-table" | "tracking-card";
  brandId: BrandId;
  fromName: string;
  subject: string;
  preview: string;
  lesson: [string, string, string];
  clues: Clue[];
  heroTitle: string;
  heroCaption: string;
  reference?: { label: string; value: string };
  fromLocalPart?: string;
  fromDomain?: string;
  preheader?: string;
  bodyParagraphs?: string[];
  ctaLabel?: string;
  footerLines?: string[];
  portalStage?: boolean;
  smsBody?: string;
  lineItems?: { label: string; amount: string }[];
};
export type ScenarioCategory = "delivery" | "bank-payment" | "subscriptions" | "tech-support" | "school-kids" | "account-lockout";
export type BrandId = "swiftbox" | "riverline" | "streamly" | "softshield" | "maple-district" | "paynest" | "crestway" | "cloudnook" | "sharefold";
export type BotInstall = {
  active: boolean;
  organizerEmail: string | null;
  caps: string[];
  householdPaused: boolean;
  token?: string;
};
