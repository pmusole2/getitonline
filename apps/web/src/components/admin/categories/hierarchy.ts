import type { Doc, Id } from "../../../../../../convex/_generated/dataModel";

export type Category = Doc<"categories">;
export type CategoryId = Id<"categories">;

export function hierarchy(categories: Category[]) {
  const children = new Map<CategoryId | undefined, Category[]>();
  const sorted = [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  for (const category of sorted) {
    const siblings = children.get(category.parentId) ?? [];
    siblings.push(category);
    children.set(category.parentId, siblings);
  }
  const rows = (children.get(undefined) ?? []).flatMap((root) => [
    { category: root, level: "l1" as const, path: root.name },
    ...(children.get(root._id) ?? []).flatMap((child) => [
      {
        category: child,
        level: "l2" as const,
        path: root.name + " / " + child.name,
      },
      ...(children.get(child._id) ?? []).map((leaf) => ({
        category: leaf,
        level: "l3" as const,
        path: root.name + " / " + child.name + " / " + leaf.name,
      })),
    ]),
  ]);
  return { rows, children };
}

export function parentOptions(tree: ReturnType<typeof hierarchy>, current?: Category) {
  const locked = current && tree.children.has(current._id);
  return tree.rows
    .filter(
      ({ category, level }) =>
        level !== "l3" && category._id !== current?._id && (!locked || category._id === current?.parentId),
    )
    .sort((a, b) => a.path.localeCompare(b.path));
}
