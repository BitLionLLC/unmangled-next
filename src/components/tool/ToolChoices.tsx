"use client";

import { useRouter } from "next/navigation";
import { limits } from "@/config/site";
import { type ToolId, toolPath, tools } from "@/config/tools";
import { handOff } from "@/lib/handoff";

/** Buttons that open a tool with these files already in it. */
export function ToolChoices({ files, tools: ids }: { files: File[]; tools: ToolId[] }) {
  const router = useRouter();
  const fits = (id: ToolId) => (id === "compare" || id === "lookup" ? files.length <= 2 : id === "merge" ? files.length <= limits.mergeFiles : true);
  const open = (id: ToolId) => {
    // The older of two versions goes first, as it does when both are dropped on that page.
    handOff(id, id === "compare" ? files.toSorted((a, b) => a.lastModified - b.lastModified) : files);
    router.push(toolPath(id));
  };
  return (
    <ul className="my-3 flex flex-wrap gap-3">
      {ids.filter(fits).map((id) => (
        <li key={id}>
          <button type="button" className="btn btn-plain" onClick={() => open(id)}>
            {tools[id].short}
          </button>
        </li>
      ))}
    </ul>
  );
}
