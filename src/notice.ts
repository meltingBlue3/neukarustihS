import { create } from "zustand";

// The one transient message shown to the user, from anywhere in the app.
export const useNotice = create<{ message: string; id: number }>(() => ({
  message: "",
  id: 0,
}));
export const notify = (message: string) =>
  useNotice.setState((s) => ({ message, id: s.id + 1 }));
