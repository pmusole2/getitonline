import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ROUTES } from "@/lib/constants";
import { csvTemplate, maxBytes, maxRows, previewCsv, type PreviewRow } from "./csv";

type Result = { status: "Created"; id: string } | { status: "Creating…" | "Failed" | "Unknown" };

export function CsvImport() {
  const categories = useQuery(api.categories.getCategoriesTree);
  const create = useMutation(api.products.createProduct);
  const [text, setText] = useState("");
  const [fileMessage, setFileMessage] = useState("");
  const [reading, setReading] = useState(false);
  const [batch, setBatch] = useState<PreviewRow[]>();
  const [results, setResults] = useState<Record<number, Result>>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const active = useRef(false);

  useLayoutEffect(() => {
    active.current = true;
    function warn(e: BeforeUnloadEvent) {
      if (running.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    function stop() { running.current = false; }
    function leave() { active.current = false; stop(); }
    function navigate(e: MouseEvent) {
      if (running.current && !e.metaKey && !e.ctrlKey && e.target instanceof Element && e.target.closest("a[href]:not([target=_blank])")) {
        if (!window.confirm("Leave import? The current request may finish. Check your listings before restarting.")) {
          e.preventDefault();
          e.stopPropagation();
        } else stop();
      }
    }
    if (typeof window === "undefined") return leave;
    window.addEventListener("beforeunload", warn);
    window.addEventListener("pagehide", stop);
    window.addEventListener("popstate", stop);
    window.addEventListener("click", navigate, true);
    return () => {
      leave();
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("popstate", stop);
      window.removeEventListener("click", navigate, true);
    };
  }, []);

  const preview = useMemo(() => text && categories ? previewCsv(text, categories) : { rows: [] }, [text, categories]);
  const rows = batch ?? preview.rows;
  const invalid = rows.filter(row => row.errors.length).length;
  const remaining = rows.filter(row => !results[row.number]);
  const created = rows.filter(row => results[row.number]?.status === "Created").length;

  async function readFile(file: File) {
    setText("");
    setFileMessage("");
    if (file.size > maxBytes || !/\.csv$/i.test(file.name)) {
      setFileMessage("Choose a .csv file up to 1 MiB.");
      return;
    }
    setReading(true);
    try {
      const csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!csv.trim()) throw new Error();
      setText(csv);
    } catch {
      setFileMessage("Could not read the file. Choose a non-empty UTF-8 CSV.");
    } finally {
      setReading(false);
    }
  }

  async function run(queue: PreviewRow[]) {
    if (invalid || busy || running.current || !active.current || !queue.length) return;
    running.current = true;
    setBusy(true);
    setBatch(rows);
    try {
      for (const row of queue) {
        if (!active.current || !running.current || !row.draft) break;
        const record = (result: Result) => setResults(old => ({ ...old, [row.number]: result }));
        record({ status: "Creating…" });
        try {
          const id = await create(row.draft);
          record({ status: "Created", id });
        } catch (error) {
          // Only a server rejection proves this mutation did not commit.
          const rejected = error instanceof Error && error.message.startsWith("[CONVEX M(products:createProduct)]");
          record({ status: rejected ? "Failed" : "Unknown" });
          break;
        }
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  if (!categories) return <p>Loading categories…</p>;
  if (!categories.length) return <p>No active categories available.</p>;
  return <div className="container min-w-0 space-y-5 py-6">
    <Link className="text-sm underline" href={ROUTES.SELL}>Back to seller dashboard</Link>
    <div>
      <h1 className="text-2xl font-bold">Import listings</h1>
      <p className="text-muted-foreground">Create drafts only. Open each draft to finish it and submit for review.</p>
    </div>
    {!batch && <section className="grid gap-5 rounded-xl border p-4 lg:grid-cols-[1fr_2fr]">
      <div className="min-w-0 space-y-3 text-sm">
        <Button asChild variant="outline"><a download="listings.csv"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(csvTemplate)}>Download template</a></Button>
        <p>UTF-8 CSV · 1 MiB · up to {maxRows} products. Replace the sample row and match active categories by name, slug or ID.</p>
        <p>Separate 3–8 HTTP(S) image URLs and 5–10 features with |. Use a white background for the first image. The editor allows up to 5 features when submitting.</p>
        <label className="block font-medium">Choose CSV file
          <input className="mt-1 block w-full cursor-pointer file:mr-2 file:rounded file:bg-secondary file:p-2" type="file" accept=".csv"
            disabled={reading} onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void readFile(file);
            }} />
        </label>
        {reading && <p role="status">Reading file…</p>}
        {fileMessage && <p role="alert">{fileMessage}</p>}
      </div>
      <label className="min-w-0 text-sm font-medium">Paste or edit CSV
        <Textarea className="mt-2 h-56 font-mono text-xs" placeholder="sku,title,brand,…" value={text}
          disabled={reading} onChange={e => { setFileMessage(""); setText(e.target.value); }} />
      </label>
    </section>}
    {preview.error && !batch && <p role="alert" className="text-destructive">{preview.error}</p>}
    {!!rows.length && <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold" aria-live="polite">{batch ? created + " of " + rows.length + " drafts created" :
          "Preview · " + rows.length + " rows · " + invalid + " with errors"}</h2>
        {remaining.length > 0 && <Button disabled={busy || !!invalid} onClick={() => run(remaining)}>
          {batch ? "Continue untried rows" : "Create drafts"}
        </Button>}
        {batch && !busy && <Button variant="outline" onClick={() => {
          setBatch(undefined); setResults({}); setText("");
        }}>Start new import</Button>}
      </div>
      {busy && <p role="status">Importing one row at a time. Stay on this page. Leaving stops further rows.</p>}
      {batch && created < rows.length && !busy && <p role="alert">Import paused. Check SKUs in{" "}
        <Link className="underline" href={ROUTES.SELL} target="_blank">your listings</Link> before retrying.
        An unknown row may already exist. Continue skips all attempted rows.</p>}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm [&_td]:p-3 [&_th]:p-3">
          <thead className="bg-muted"><tr><th>Row</th><th>SKU / Listing</th><th>Price (K) / Stock</th><th>Status</th></tr></thead>
          <tbody>{rows.map(row => {
            const result = results[row.number];
            const { draft } = row;
            return <tr className="border-t align-top" key={row.number}>
              <td>{row.number}</td>
              <td className="max-w-xs break-words"><strong>{row.sku}</strong><br/>{row.title}
                {draft && <details><summary className="cursor-pointer">Image URLs</summary>
                  {draft.images.map((url, i) => <p className="break-all" key={i}>{url}</p>)}</details>}
              </td>
              <td>{row.price || "—"} / {row.stock || "—"}</td>
              <td>{row.errors.length ? <ul className="text-destructive">{row.errors.map((error, i) => <li key={i}>{error}</li>)}</ul>
                : result?.status === "Created" ? <Link className="underline" href={ROUTES.EDIT_LISTING(result.id)}>Created · Edit draft</Link>
                : result?.status ?? (batch ? "Not tried" : "Ready")}
                {(result?.status === "Failed" || result?.status === "Unknown") &&
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => {
                    if (result.status === "Failed" || window.confirm("Have you checked that this SKU was not created? Retry this row?")) void run([row]);
                  }}>Retry row {row.number}</Button>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>}
  </div>;
}
