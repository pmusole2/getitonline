import { useState } from "react";
import { useQuery } from "convex/react";
import { ChevronDown, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CategoryDialog, type Action, Thumbnail } from "./CategoryDialog";
import { hierarchy, type CategoryId } from "./hierarchy";

const labels = { l1: "Category", l2: "Subcategory", l3: "Classification" };

export function CategoryManager({ adminId }: { adminId: Id<"users"> }) {
  const categories = useQuery(api.categories.getAllCategories, { adminId });
  const [action, setAction] = useState<Action>();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [expanded, setExpanded] = useState<CategoryId[]>([]);
  if (!categories) return <p role="status">Loading categories…</p>;

  const tree = hierarchy(categories);
  const query = search.trim().toLowerCase();
  const filtering = !!query || filter !== "All";
  const open = new Set(expanded);
  const parents = new Map(categories.map((c) => [c._id, c.parentId]));
  const rows = tree.rows.filter(({ category, path }) => {
    const { parentId, isActive, slug, description, image } = category;
    if (!filtering) {
      if (!parentId) return true;
      const grandparent = parents.get(parentId);
      return open.has(parentId) && (!grandparent || open.has(grandparent));
    }
    if (filter === "Parents" && parentId) return false;
    if (filter === "Subcategories" && !parentId) return false;
    if (filter === "Inactive" && isActive) return false;
    return [path, slug, description, image].some((value) => value?.toLowerCase().includes(query));
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Categories</h1>
        <div className="flex flex-wrap gap-2">
          {!categories.length && (
            <Button variant="outline" onClick={() => setAction({ kind: "Seed defaults" })}>
              Seed defaults
            </Button>
          )}
          <Button onClick={() => setAction({ kind: "Create category" })}>Add category</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Search categories"
          placeholder="Search by name or slug"
          className="bg-background sm:max-w-xs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {["All", "Parents", "Subcategories", "Inactive"].map((value) => (
          <Button
            key={value}
            size="sm"
            aria-pressed={filter === value}
            variant={filter === value ? "secondary" : "outline"}
            onClick={() => setFilter(value)}
          >
            {value}
          </Button>
        ))}
        <span role="status" className="text-muted-foreground text-sm sm:ml-auto">
          {rows.length} visible · {categories.length} total
        </span>
      </div>
      <ul className="divide-y rounded-xl border bg-card">
        {!rows.length && (
          <li className="p-8 text-center">
            {categories.length ? "No categories match" : "No categories yet"}
          </li>
        )}
        {rows.map(({ category, level, path }) => {
          const { _id, name, slug, image, sortOrder, isActive } = category;
          const count = tree.children.get(_id)?.length;
          const isOpen = open.has(_id);
          return (
            <li key={_id} className="flex flex-wrap items-center gap-2 p-3 sm:gap-4">
              <div
                className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1"
                style={{
                  paddingLeft: filtering ? 0 : { l1: 0, l2: 18, l3: 36 }[level],
                }}
              >
                {count && !filtering ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={name}
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpanded(isOpen ? expanded.filter((id) => id !== _id) : [...expanded, _id])
                    }
                  >
                    {isOpen ? <ChevronDown /> : <ChevronRight />}
                  </Button>
                ) : (
                  <span className="w-9 shrink-0" />
                )}
                {image && <Thumbnail image={image} />}
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="font-medium">{filtering ? path : name}</p>
                  <p className="text-xs text-muted-foreground">
                    {labels[level]} · {slug}
                    {count ? " · " + count + (count === 1 ? " child" : " children") : ""}
                  </p>
                </div>
              </div>
              <span className="text-sm text-muted-foreground">Sort {sortOrder}</span>
              <Badge variant={isActive ? "secondary" : "outline"}>{isActive ? "Active" : "Inactive"}</Badge>
              <div className="ml-auto">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={"Edit " + name}
                  onClick={() => setAction({ kind: "Edit category", category })}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={"Delete " + name}
                  onClick={() => setAction({ kind: "Delete category", category })}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {action && (
        <CategoryDialog action={action} tree={tree} adminId={adminId} close={() => setAction(undefined)} />
      )}
    </div>
  );
}
