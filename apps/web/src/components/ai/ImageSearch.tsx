"use client";

import { type ChangeEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/constants";
import { browserStore, isAiConsentAllowed, watchConsent } from "@/hooks/aiConsentGate";
import { aiFailureMessage } from "@gettitonline/shared";
import {
  assertVisualSearchFile,
  encodeVisualSearchImage,
  VisualSearchImageError,
} from "../../../../../packages/shared/src/ai/aiSearchImage";
import { useAiActions } from "@/hooks/useAiActions";
import { useAiConsentGate } from "@/hooks/useAiConsentGate";
async function fileToSearchDataUrl(file: File): Promise<string> {
  // Refused before decoding, so an oversized or non-image file costs no memory.
  assertVisualSearchFile(file);

  const objectUrl = URL.createObjectURL(file);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Could not read image."));
      element.src = objectUrl;
    });

    // The shared encoder bounds both edges and lowers quality until the data URL fits the backend limit.
    return encodeVisualSearchImage({ width: image.naturalWidth, height: image.naturalHeight }, (size, quality) => {
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;

      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Could not prepare image search.");
      }

      context.drawImage(image, 0, 0, size.width, size.height);
      return canvas.toDataURL("image/jpeg", quality);
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ImageSearch({ params = "" }: { params?: string }) {
  const router = useRouter();
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [imageSearchLoading, setImageSearchLoading] = useState(false);
  const [imageSearchError, setImageSearchError] = useState<string | null>(null);
  const ai = useAiActions();
  const aiGate = useAiConsentGate(ai.subject);

  const runImageSearch = async (file: File) => {
    setImageSearchLoading(true);
    setImageSearchError(null);

    let withdrawn = false;
    const stop = watchConsent(() => {
      void isAiConsentAllowed(browserStore, ai.subject, "image_search").then((ok) => {
        if (!ok) withdrawn = true;
      });
    });
    try {
      const imageDataUrl = await fileToSearchDataUrl(file);
      if (withdrawn || !ai.isCurrent()) return;
      const result = await ai.visualSearch({ imageDataUrl });
      // A result for a previous account must not navigate the new account to its search.
      if (
        !ai.isCurrent() ||
        withdrawn ||
        !(await isAiConsentAllowed(browserStore, ai.subject, "image_search")) ||
        !ai.isCurrent()
      )
        return;
      const visualQuery = result.query.trim();

      if (!visualQuery) {
        setImageSearchError("Image search could not find search words in this photo. Try a text search instead.");
        return;
      }

      const next = new URLSearchParams(params);
      next.set("q", visualQuery);
      router.push(`${ROUTES.SEARCH}?${next}`);
    } catch (error: unknown) {
      // A photo that cannot be prepared is explained as it is. A result for a previous account shows nothing.
      const message = error instanceof VisualSearchImageError ? error.message : aiFailureMessage(error);
      if (message !== null && ai.isCurrent()) {
        setImageSearchError(`${message} Try a text search instead.`);
      }
    } finally {
      stop();
      setImageSearchLoading(false);
    }
  };

  const handleImageSearch = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    try {
      await aiGate.runWithConsent(
        "image_search",
        () => runImageSearch(file),
        () => setImageSearchError("Image search is off until you allow AI features. Try a text search instead."),
      );
    } finally {
      setImageSearchLoading(false);
    }
  };

  return (
    <>
      {aiGate.consentDialog}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute right-1 top-6 h-10 w-10 -translate-y-1/2"
        onClick={() => imageInputRef.current?.click()}
        disabled={imageSearchLoading}
        aria-label="Search by image"
      >
        {imageSearchLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
      </Button>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => void handleImageSearch(event)}
      />
      {imageSearchError ? (
        <p role="alert" className="text-sm text-destructive">
          {imageSearchError}
        </p>
      ) : null}
    </>
  );
}
