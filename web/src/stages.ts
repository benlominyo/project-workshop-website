export const STAGES = ["Intake", "Diagnostics", "Repair", "Ready", "Collected"] as const;
export type Stage = (typeof STAGES)[number];
