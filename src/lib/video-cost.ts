// Estimated video provider charges for one live session, for the host to see.
// USD pay-as-you-go list rates, HD (720p), from the provider's pricing page,
// December 2026. Update here when they change. The platform fee is not set yet.
export const VIDEO_RATES_USD = {
  participantMin: 0.004, // on stage, or anyone in an interactive call
  viewerMin: 0.001, // watching the stream
  encodingMin: 0.04, // turning the stage into a stream
  recordingMin: 0.015,
} as const;

export interface CostLine {
  label: string;
  usd: number;
}

export function estimateVideoCost(p: {
  audience: "interactive" | "livestream";
  minutes: number;
  /** Host and speakers. */
  stage: number;
  attendees: number;
  recording: boolean;
}): { lines: CostLine[]; totalUsd: number } {
  const r = VIDEO_RATES_USD;
  const lines: CostLine[] =
    p.audience === "interactive"
      ? [
          {
            label: `${p.stage + p.attendees} people in the call`,
            usd: (p.stage + p.attendees) * p.minutes * r.participantMin,
          },
        ]
      : [
          {
            label: `${p.stage} on stage`,
            usd: p.stage * p.minutes * r.participantMin,
          },
          { label: "Streaming the stage", usd: p.minutes * r.encodingMin },
          {
            label: `${p.attendees} viewers`,
            usd: p.attendees * p.minutes * r.viewerMin,
          },
        ];
  if (p.recording)
    lines.push({ label: "Recording", usd: p.minutes * r.recordingMin });
  return { lines, totalUsd: lines.reduce((sum, l) => sum + l.usd, 0) };
}
