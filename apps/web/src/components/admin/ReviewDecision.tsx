"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export type Listing = FunctionReturnType<typeof api.products.getPendingReviewListings>[number];
type Category = Id<"categories">;
const labels = { approved: "Approve", changes_requested: "Request changes", rejected: "Reject", suspended: "Suspend" };
export type Decision = {
  decision: keyof typeof labels;
  reviewNotes?: string;
  skuOverride?: string;
  correctedCategoryId?: Category;
  correctedSubcategoryId?: Category;
  correctedClassificationId?: Category;
};

export function ReviewDecision({
  rows,
  bulk,
  busy,
  notice,
  close,
  submit,
}: {
  rows: Listing[];
  bulk: boolean;
  busy: boolean;
  notice: string;
  close: () => void;
  submit: (args: Decision) => void;
}) {
  const row = bulk ? undefined : rows[0];
  const tree = useQuery(api.categories.getCategoriesTree, row ? {} : "skip");
  const [path, setPath] = useState([row?.categoryId, row?.subcategoryId, row?.classificationId]);
  const [notes, setNotes] = useState("");
  const [sku, setSku] = useState(row?.sku ?? "");
  const [error, setError] = useState("");
  const parent = tree?.find((c) => c._id === path[0]);
  const child = parent?.subcategories.find((c) => c._id === path[1]);
  const leaf = child?.classifications.find((c) => c._id === path[2]);

  function decide(decision: Decision["decision"]) {
    const reviewNotes = notes.trim();
    if (!reviewNotes && (decision === "changes_requested" || decision === "rejected"))
      return setError("Enter notes explaining this decision.");
    const args: Decision = { decision, reviewNotes: reviewNotes || undefined };
    if (row) {
      if (row.sku && !sku.trim()) return setError("A saved SKU cannot be cleared here.");
      const changed = path[0] !== row.categoryId || path[1] !== row.subcategoryId || path[2] !== row.classificationId;
      if (changed) {
        if (!parent || ((row.subcategoryId || path[1]) && !child) || ((row.classificationId || path[2]) && !leaf))
          return setError("Choose matching categories. Saved levels cannot be cleared here.");
        args.correctedCategoryId = parent._id;
        args.correctedSubcategoryId = child?._id;
        args.correctedClassificationId = leaf?._id;
      }
      if (sku.trim() !== (row.sku ?? "")) args.skuOverride = sku.trim();
    } else if (!window.confirm(labels[decision] + " for " + rows.length + " selected listings?")) return;
    setError("");
    submit(args);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent showCloseButton={!busy} className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row ? row.title : "Review " + rows.length + " listings"}</DialogTitle>
          <DialogDescription className="max-h-32 overflow-auto break-words">
            {row ? row.description : rows.map((r) => r.title).join(", ")}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={busy} className="grid gap-3 text-sm">
          {row && (
            <>
              {row.reviewNotes && <p>Previous notes — {row.reviewNotes}</p>}
              <label>
                SKU
                <Input aria-label="SKU" value={sku} onChange={(e) => setSku(e.target.value)} />
              </label>
              {[tree, parent?.subcategories, child?.classifications].map((options, i) => (
                <label key={i}>
                  {["Category", "Subcategory", "Classification"][i]}
                  <select
                    aria-label={["Category", "Subcategory", "Classification"][i]}
                    className="block w-full rounded-md border bg-background p-2"
                    disabled={!options?.length}
                    value={path[i] ?? ""}
                    onChange={(e) => setPath([...path.slice(0, i), (e.target.value as Category) || undefined])}
                  >
                    <option value="">{tree ? "Choose a level" : "Loading…"}</option>
                    {path[i] && !options?.some((c) => c._id === path[i]) && <option value={path[i]}>Current (unavailable)</option>}
                    {options?.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </>
          )}
          <label>
            Notes (required for changes or rejection)
            <textarea aria-label="Notes" className="block w-full rounded-md border p-2" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <p role="alert">{error || notice}</p>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(labels) as Decision["decision"][]).map((key) => (
              <Button
                key={key}
                variant={key === "approved" ? "default" : key === "rejected" ? "destructive" : "outline"}
                onClick={() => decide(key)}
              >
                {labels[key]}
              </Button>
            ))}
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
