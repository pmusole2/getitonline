export type MobileMoneyProvider = "mtn" | "airtel" | "zamtel";

// Matches the frozen collection producer's normalizePhone/isValidPhone contract: trim only, then test.
// Keep this local boundary in parity tests; the private provider transport is not an app dependency.
export function checkoutPayerPhoneValid(phone: string | undefined): boolean {
  return (
    typeof phone === "string" && /^[0-9+][0-9+ ]{4,31}$/.test(phone.trim())
  );
}

export function checkoutPoints(text: string): number | null {
  if (text === "") return 0;
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * Format Zambian phone number
 */
export function formatZambianPhoneNumber(phone: string): string {
  // Remove all non-digits
  const digits = phone.replace(/\D/g, "");

  // If starts with 260, keep as is
  if (digits.startsWith("260")) {
    return digits;
  }

  // If starts with 0, replace with 260
  if (digits.startsWith("0")) {
    return "260" + digits.slice(1);
  }

  // Otherwise, assume it needs 260 prefix
  return "260" + digits;
}

/**
 * Detect mobile money provider from phone number
 */
export function detectProvider(phone: string): MobileMoneyProvider | null {
  const formatted = formatZambianPhoneNumber(phone);
  const prefix = formatted.slice(3, 5); // Get the 2 digits after 260

  // MTN prefixes: 96, 97
  if (["96", "97"].includes(prefix)) return "mtn";

  // Airtel prefixes: 95, 77
  if (["95", "77"].includes(prefix)) return "airtel";

  // Zamtel prefixes: 95 (some), 50, 51
  if (["50", "51"].includes(prefix)) return "zamtel";

  return null;
}
