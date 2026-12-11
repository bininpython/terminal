import type { sources } from "./config";
export type Agency = keyof typeof sources;
export type Entry = {
  agency: Agency;
  title: string;
  time: number;
  url: string;
  tag: string;
};
export type Report = {
  items: Entry[];
  checked: number | null;
  state: "ok" | "stale" | "offline";
};
export type Reports = Record<Agency, Report>;
