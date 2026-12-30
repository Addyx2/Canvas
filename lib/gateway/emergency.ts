// Words that mean someone may be in danger. Gateway never tries to handle
// these itself: it tells the person to call 999 and gets a member of staff.
const PATTERNS = [
  /\b(999|112|ambulance|paramedic)\b/i,
  /\b(not|isn'?t|stopped)\s+breathing\b/i,
  /\b(can'?t|cannot|struggling to|trouble)\s+breath(e|ing)\b/i,
  /\bnine nine nine\b/i,
  /\b(unconscious|unresponsive|collapsed?|seizures?|fitting|stroke|heart attack|chest pains?|choking|overdosed?|bleeding (heavily|badly|a lot)|(won'?t|not) wak(e|ing) up)\b/i,
  /\bha(s|ve)\s+(had\s+a\s+)?fall(en)?\b|\bfell\b|\bon the floor\b/i,
  /\b(suicid\w*|kill (my|him|her|them)sel(f|ves)|self[- ]harm)\b/i,
  /\b(abus\w*|safeguarding|assault\w*|hit me|hurting (me|him|her))\b/i,
  /\b(fire|smoke|gas leak|smells? (of )?gas)\b/i,
  /\bemergency\b/i,
];

export function looksLikeEmergency(text: string): boolean {
  // Phones type a curly apostrophe.
  const plain = text.replace(/[\u2018\u2019]/g, "'");
  return PATTERNS.some((p) => p.test(plain));
}

export const EMERGENCY_REPLY =
  "If anyone is in danger or needs urgent medical help, call 999 now. I'm getting a member of our team to you straight away.";
