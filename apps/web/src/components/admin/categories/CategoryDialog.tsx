import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { useStorageUpload, storageUploadMessage } from "@/hooks/useStorageUpload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { parentOptions, type Category, type hierarchy } from "./hierarchy";

export type Action =
  | { kind: "Create category" | "Seed defaults"; category?: never }
  | { kind: "Edit category" | "Delete category"; category: Category };

function toSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function imageUrl(value: string) {
  const text = value.trim();
  if (!text) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : "https://" + text);
    if (["http:", "https:"].includes(url.protocol)) return url.href;
  } catch {}
  return null;
}

export function Thumbnail({ image }: { image: string }) {
  const src = imageUrl(image);
  // Admin-provided URLs can be hosted outside Next's configured image domains.
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" referrerPolicy="no-referrer" className="size-10 rounded object-cover" />
  ) : null;
}

export function CategoryDialog({
  action,
  tree,
  adminId,
  close,
}: {
  action: Action;
  tree: ReturnType<typeof hierarchy>;
  adminId: Id<"users">;
  close: () => void;
}) {
  const { kind, category } = action;
  const create = useMutation(api.categories.createCategory);
  const update = useMutation(api.categories.updateCategory);
  const remove = useMutation(api.categories.deleteCategory);
  const seed = useMutation(api.categories.seedCategories);
  const upload = useStorageUpload();
  const [name, setName] = useState(category?.name ?? "");
  const [slug, setSlug] = useState(category?.slug ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [image, setImage] = useState(category?.image ?? "");
  const [order, setOrder] = useState(String(category?.sortOrder ?? 0));
  const [active, setActive] = useState(category?.isActive ?? true);
  const [parent, setParent] = useState<string>(category?.parentId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const options = parentOptions(tree, category);
  const locked = category && tree.children.has(category._id);
  const deleting = kind === "Delete category";
  const seeding = kind === "Seed defaults";

  async function run(operation: () => Promise<void>, dismiss: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await operation();
      if (dismiss) close();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      const reason = [
        "Cannot delete category with products",
        "Cannot delete category with subcategories",
        "Category with this slug already exists",
        "Categories already seeded",
      ].find((text) => message.includes(text));
      setError(
        reason ??
          (deleting
            ? "Could not delete. Check for subcategories or products and try again."
            : "Could not complete the request. Try again."),
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function submit() {
    if (kind === "Delete category") {
      await remove({ adminId, categoryId: category._id });
    } else if (seeding) {
      await seed({ adminId });
    } else {
      const url = imageUrl(image);
      const selected = options.find((row) => row.category._id === parent);
      if (!name.trim() || !slug) return setError("Name and slug are required.");
      if (url === null) return setError("Enter a valid HTTP or HTTPS image URL.");
      if (!order.trim() || !Number.isSafeInteger(Number(order)))
        return setError("Sort order must be a whole number.");
      if (
        (parent && !selected) ||
        (!parent && category?.parentId) ||
        (locked && parent !== (category.parentId ?? ""))
      )
        return setError("Choose a valid parent. Move children first before changing their parent.");
      const level = !selected ? "l1" : selected.level === "l1" ? "l2" : "l3";
      const fields = {
        adminId,
        name: name.trim(),
        slug,
        description: description.trim(),
        image: url,
        sortOrder: Number(order),
        parentId: selected?.category._id,
      };
      if (category)
        await update({
          ...fields,
          level,
          categoryId: category._id,
          isActive: active,
        });
      else
        await create({
          ...fields,
          level,
          image: url || undefined,
          description: fields.description || undefined,
        });
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]"
        showCloseButton={!busy}
      >
        <DialogTitle>{kind}</DialogTitle>
        <DialogDescription>
          {deleting
            ? "Delete " +
              category.name +
              "? Only categories without subcategories or products can be deleted."
            : seeding
              ? "Add the default categories, subcategories and classifications?"
              : "Name and slug are required."}
        </DialogDescription>
        <form
          className="min-w-0 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(submit, true);
          }}
        >
          {!deleting && !seeding && (
            <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm">
              <label>
                Name
                <Input
                  required
                  value={name}
                  onChange={(e) => {
                    if (!slug || slug === toSlug(name)) setSlug(toSlug(e.target.value));
                    setName(e.target.value);
                  }}
                />
              </label>
              <label>
                Slug
                <Input required value={slug} onChange={(e) => setSlug(toSlug(e.target.value))} />
              </label>
              <label>
                Description
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
              <label>
                Parent category
                <select
                  disabled={locked}
                  value={parent}
                  onChange={(e) => setParent(e.target.value)}
                  className="block h-9 w-full rounded-md border bg-background px-2"
                >
                  {!category?.parentId && <option value="">Top level</option>}
                  {options.map(({ category, path }) => (
                    <option key={category._id} value={category._id}>
                      {path}
                    </option>
                  ))}
                </select>
              </label>
              {locked ? (
                <p>Move children first to change the parent.</p>
              ) : (
                category?.parentId && <p>Existing children must have a parent.</p>
              )}
              <div className="flex items-end gap-4">
                <label className="min-w-0 flex-1">
                  Sort order
                  <Input
                    required
                    type="number"
                    step="1"
                    value={order}
                    onChange={(e) => setOrder(e.target.value)}
                  />
                </label>
                {category && (
                  <label className="flex h-9 shrink-0 items-center gap-2">
                    <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
                    Active
                  </label>
                )}
              </div>
              <label>
                Image URL
                <Input value={image} onChange={(e) => setImage(e.target.value)} />
              </label>
              {image && (
                <div className="flex gap-2">
                  <Thumbnail image={image} />
                  <Button type="button" variant="outline" onClick={() => setImage("")}>
                    Remove image
                  </Button>
                </div>
              )}
              <label>
                Upload image (JPEG or PNG, up to 5 MB)
                <Input
                  type="file"
                  accept="image/jpeg,image/png"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024)
                      return setError("Choose a JPEG or PNG up to 5 MB.");
                    void run(async () => {
                      const result = await upload(file);
                      if (result.status === "uploaded") setImage(result.url);
                      else setError(storageUploadMessage(result));
                    }, false);
                  }}
                />
              </label>
            </fieldset>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy} variant={deleting ? "destructive" : "default"}>
              {busy ? "Working…" : deleting ? "Delete" : seeding ? "Seed defaults" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
