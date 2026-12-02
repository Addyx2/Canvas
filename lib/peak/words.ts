// Peak's volume is Chorals (Flowstate spec/peak.md, D44): "1 Choral", "25 Chorals".
export const choral = (n: number) => `${n.toLocaleString("en-GB")} Choral${Math.abs(n) === 1 ? "" : "s"}`;
