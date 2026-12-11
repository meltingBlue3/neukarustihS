import type { LyricSegment } from "../../music/lyrics";

export function LyricText({ text, segments, showFurigana = true }: {
  text: string;
  segments?: LyricSegment[];
  showFurigana?: boolean;
}) {
  if (!showFurigana || !segments?.length) return text || "♪";
  return segments.map((part, index) => part.reading ? (
    <ruby key={index}>{part.text}<rp>（</rp><rt>{part.reading}</rt><rp>）</rp></ruby>
  ) : <span key={index}>{part.text}</span>);
}
