"use client";

import { useEffect, useState } from "react";
import { plural } from "@/lib/format";
import { refreshLicense } from "@/lib/license";
import { deleteRecipes, STILL_STORED } from "@/lib/recipe-sync";
import { useRecipes } from "@/lib/recipes/store";
import { CLEAR_EVENT, clearWork, removeExpiredWork } from "@/lib/work";

/** Runs on every page: deletes saved work after 24 hours, and renews a license if there is one. */
export function ClearMyData() {
  const [message, setMessage] = useState("");
  const recipes = useRecipes();
  useEffect(() => {
    void removeExpiredWork();
    void refreshLicense();
  }, []);
  const clear = async () => {
    window.dispatchEvent(new Event(CLEAR_EVENT));
    await clearWork();
    setMessage("Cleared. No file is open or saved in this browser. A license or saved recipes, if you have any, are still here.");
  };
  const clearRecipes = async () => {
    const { problem, onlyHere } = await deleteRecipes(recipes.map((r) => r.id));
    setMessage(problem ?? (onlyHere ? STILL_STORED : "Your recipes are deleted too, here and from our server. A license, if you have one, is still here."));
  };
  return (
    <div>
      <button type="button" className="btn-link" onClick={() => void clear()}>
        Clear my data
      </button>
      <p role="status" className="max-w-[48ch]">{message}</p>
      {message && recipes.length > 0 && (
        <button
          type="button"
          className="btn-link"
          onClick={() => void clearRecipes()}
        >
          {`Also delete my ${plural(recipes.length, "saved recipe")}`}
        </button>
      )}
    </div>
  );
}
