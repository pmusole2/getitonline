import type { Doc } from "../../../../../convex/_generated/dataModel";

export function RequestedItems({
  request,
  order,
}: {
  request: Doc<"returnRequests">;
  order?: Doc<"orders"> | null;
}) {
  return (
    <ul className="text-sm">
      {request.requestedItems.map(({ productId, quantity }, i) => (
        <li key={i}>
          {order?.items.find((item) => item.productId === productId)?.title ??
            productId}{" "}
          × {quantity}
        </li>
      ))}
    </ul>
  );
}

export function Photos({ urls }: { urls?: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {urls
        ?.filter((url) => /^https:\/\//i.test(url))
        .map((url, i) => (
          <a key={i} href={url} target="_blank" rel="noreferrer">
            {/* Evidence is stored on user-specific storage hosts. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              referrerPolicy="no-referrer"
              className="size-24 rounded-md object-cover"
              alt={`View photo ${i + 1}`}
            />
          </a>
        ))}
    </div>
  );
}
