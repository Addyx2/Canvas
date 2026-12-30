// The modules Canvas hosts. Each manifest is the contract a platform agrees to
// when it installs the module: what the module shows, the events it sends and
// receives, and the actions it asks the platform to carry out.

export type ModuleStatus = "pilot" | "planned";

export interface ModuleManifest {
  key: string;
  name: string;
  tagline: string;
  description: string;
  status: ModuleStatus;
  /** Path under /embed that renders the module inside a platform. */
  embedPath: string;
  /** Events the module sends to the platform (outbound webhooks). */
  emits: { type: string; description: string }[];
  /** Events the module accepts from the platform. */
  consumes: { type: string; description: string }[];
  /**
   * Actions the module asks the platform to carry out through the platform's
   * own tools. The platform applies its own permissions, approvals and audit.
   */
  actions: { name: string; description: string; changesData: boolean }[];
}

export const MODULES: ModuleManifest[] = [
  {
    key: "gateway",
    name: "Gateway",
    tagline: "An AI receptionist that answers calls, texts and web chat, and takes every enquiry.",
    description:
      "Gateway is an AI receptionist for enquiries. It answers texts and web chat, and the phone if you switch that on; it answers questions from your own information, takes down new enquiries and messages, and passes them to your team. It makes no arrangements itself. Anyone who may be in danger is told to call 999 and a person is alerted, and staff can take over at any time.",
    status: "pilot",
    embedPath: "/embed/gateway",
    emits: [
      { type: "gateway.call.completed", description: "A conversation ended, with its summary." },
      { type: "gateway.enquiry.received", description: "A new enquiry, with who it's from, how to reach them and what they need." },
      { type: "gateway.message.left", description: "A message for the team." },
      { type: "gateway.handover.requested", description: "A conversation needs a person now." },
      { type: "gateway.absence.reported", description: "A known carer called or texted to say they can't make a shift, with the date and which shift." },
    ],
    consumes: [
      { type: "platform.person.updated", description: "A known contact's name or phone changed, so Gateway greets them by name." },
      { type: "platform.person.removed", description: "A person left, so Gateway stops recognising them." },
    ],
    actions: [],
  },
  {
    key: "peak",
    name: "Peak",
    tagline: "Recognition that pays: Chorals for shifts, punctuality and praise.",
    description:
      "Peak turns completed shifts, on-time clock-ins and praise into Chorals, streaks and rewards. Carers cash Chorals out through payroll or spend them on perks, and every Choral is in a ledger.",
    status: "pilot",
    embedPath: "/embed/peak",
    emits: [{ type: "peak.reward.redeemed", description: "A manager approved a reward; cash-outs carry the amount to pay through payroll." }],
    consumes: [
      { type: "platform.shift.completed", description: "A carer completed a shift." },
      { type: "platform.clock.in", description: "A carer clocked in, with how many minutes late." },
      { type: "platform.praise.received", description: "A client or manager praised a carer." },
      { type: "platform.shift.picked_up", description: "A carer picked up an open shift (their request approved, or an offer accepted). Counts towards Passionboard goals once the shift is completed." },
      { type: "platform.check.completed", description: "A carer completed a training course or a check: a milestone. Send checkId, kind (training or check) and title; never care detail." },
      { type: "platform.person.updated", description: "A carer's name changed." },
    ],
    actions: [],
  },
];

export function findModule(key: string): ModuleManifest | undefined {
  return MODULES.find((m) => m.key === key);
}

/** Event types a platform may send to an installation of this module. */
export function acceptsEvent(moduleKey: string, type: string): boolean {
  return findModule(moduleKey)?.consumes.some((e) => e.type === type) ?? false;
}
