"use client";

import { useSyncExternalStore } from "react";
import { site } from "@/config/site";

const builtIn = new Date().getFullYear();
const subscribe = () => () => {};

/** Pages are built ahead of time, so the browser corrects the year if the last build was in an earlier one. */
export function Copyright() {
  const year = useSyncExternalStore(subscribe, () => new Date().getFullYear(), () => builtIn);
  return <p>© {year} <a href={site.owner.url}>{site.owner.name}</a></p>;
}
