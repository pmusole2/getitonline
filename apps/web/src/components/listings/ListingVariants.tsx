import { useState } from "react";
import {
  addVariantAttributeValue,
  getCombinationKey,
  removeVariantAttributeValue,
  type VariantCombinationPatch,
  type VariantEditorState,
  type VariantStatus,
} from "@gettitonline/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { variantRows, type ListingState } from "./listing";

export function ListingVariants({
  state,
  onChange,
}: {
  state: ListingState;
  onChange: (next: VariantEditorState) => void;
}) {
  const [name, setName] = useState("Size");
  const [values, setValues] = useState("");
  const [error, setError] = useState("");
  const { variants, images } = state;
  const { attributes, combinationPatches } = variants;
  function add() {
    let next = attributes;
    for (const value of values.split(/[,|\n]/)) {
      const result = addVariantAttributeValue({
        attributes: next,
        attributeName: name.replace(/\s+/g, " "),
        value: value.replace(/\s+/g, " "),
      });
      if (result.issue) return setError(result.issue.message);
      next = result.attributes;
    }
    if (next.reduce((count, a) => count * a.values.length, 1) > 100)
      return setError("A product can have at most 100 variant combinations.");
    onChange({ ...variants, attributes: next });
    setError("");
    setValues("");
  }
  function media(group: "combinationMedia" | "colorMedia", key: string, label: string) {
    const selected = Object.hasOwn(variants[group], key) ? variants[group][key] : [];
    return (
      <fieldset className="flex flex-wrap gap-2">
        <legend className="text-sm">{label}</legend>
        {images.map(({ url }, i) => {
          const index = selected.indexOf(url);
          return (
            <Button
              key={url}
              size="sm"
              variant={index < 0 ? "outline" : "default"}
              aria-pressed={index >= 0}
              onClick={() =>
                onChange({
                  ...variants,
                  [group]: {
                    ...variants[group],
                    [key]: index < 0 ? [...selected, url] : selected.filter((item) => item !== url),
                  },
                })
              }
            >
              Photo {i + 1}
              {index >= 0 ? ` (${index + 1})` : ""}
            </Button>
          );
        })}
      </fieldset>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Variants</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-[180px_1fr_auto]">
          <Input
            aria-label="Attribute name"
            list="attributes"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <datalist id="attributes">
            {["Size", "Storage", "Color", "Material", "Style", "Capacity"].map((option) => (
              <option key={option}>{option}</option>
            ))}
          </datalist>
          <Input
            aria-label="Attribute values"
            placeholder="Values separated by comma or pipe"
            value={values}
            onChange={(e) => setValues(e.target.value)}
          />
          <Button variant="outline" onClick={add}>
            Add values
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {attributes.map((attribute) => (
          <div key={attribute.name} className="flex flex-wrap gap-2 items-center">
            {attribute.name}
            {attribute.values.map((value) => (
              <Button
                key={value}
                variant="secondary"
                size="sm"
                aria-label={`Remove ${attribute.name} ${value}`}
                onClick={() =>
                  onChange({
                    ...variants,
                    attributes: removeVariantAttributeValue({
                      attributes,
                      attributeName: attribute.name,
                      value,
                    }),
                  })
                }
              >
                {value} ×
              </Button>
            ))}
          </div>
        ))}
        {!!attributes.length && !!images.length && (
          <p className="text-sm text-muted-foreground">
            Select photos in display order, primary first. A row’s selection overrides shared colour
            photos.
          </p>
        )}
        {!!images.length &&
          attributes
            .find((a) => a.name.toLowerCase() === "color")
            ?.values.map((color) => (
              <div key={color}>
                {media("colorMedia", color.toLocaleLowerCase(), color + " shared photos")}
              </div>
            ))}
        {!!attributes.length &&
          variantRows(state).map((row) => {
            const key = getCombinationKey(row.attributes);
            const patch = (change: VariantCombinationPatch) =>
              onChange({
                ...variants,
                combinationPatches: {
                  ...combinationPatches,
                  [key]: { ...combinationPatches[key], ...change },
                },
              });
            return (
              <fieldset key={key} className="space-y-2 rounded-lg border p-3 min-w-0">
                <legend className="font-medium">
                  {row.attributes.map((a) => a.name + ": " + a.value).join(" · ")}
                </legend>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 text-sm">
                  <label>
                    SKU
                    <Input
                      value={row.sku}
                      onChange={(e) => patch({ sku: e.target.value.replace(/\s+/g, " ") })}
                    />
                  </label>
                  <label>
                    Price (ZMW)
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={Number.isFinite(row.price) ? row.price : ""}
                      onChange={(e) => patch({ price: e.target.valueAsNumber })}
                    />
                  </label>
                  <label>
                    Stock
                    <Input
                      type="number"
                      min="0"
                      value={Number.isFinite(row.stock) ? row.stock : ""}
                      onChange={(e) => {
                        const stock = e.target.valueAsNumber;
                        patch({
                          stock: Number.isSafeInteger(stock) && stock >= 0 ? stock : NaN,
                          ...(stock > 0 && row.stock === 0 ? { status: "active" } : {}),
                        });
                      }}
                    />
                  </label>
                  <label>
                    Status
                    <select
                      className="block w-full h-9 rounded-md border bg-background"
                      value={row.status}
                      disabled={!row.stock}
                      onChange={(e) => patch({ status: e.target.value as VariantStatus })}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                      <option value="out_of_stock">Out of stock</option>
                    </select>
                  </label>
                </div>
                {!!images.length && media("combinationMedia", key, "Row photos")}
              </fieldset>
            );
          })}
      </CardContent>
    </Card>
  );
}
