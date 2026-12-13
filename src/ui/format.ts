export const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
};
export function lyricTime(timeMs: number, precise = false) {
  const ms = Number.isFinite(timeMs) && timeMs > 0 ? Math.floor(timeMs) : 0;
  const seconds = Math.floor(ms / 1000);
  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return precise ? `${time}.${String(ms % 1000).padStart(3, "0").replace(/0$/, "")}` : time;
}
