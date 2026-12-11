export const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
};
export function lyricTime(timeMs: number, precise = false) {
  const seconds = Math.floor(timeMs / 1000);
  const time = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return precise ? `${time}.${String(timeMs % 1000).padStart(3, "0").replace(/0$/, "")}` : time;
}
