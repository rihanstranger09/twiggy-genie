export function restQuery(searchParams: URLSearchParams) {
  const output: Record<string, unknown> = {};
  const numeric = new Set(["max_price", "min_rating", "max_eta", "min_spice", "max_spice", "limit", "ttl_seconds"]);
  const booleans = new Set(["jain_friendly", "extra_confirmation", "latest"]);
  for (const [key, value] of searchParams.entries()) {
    if (numeric.has(key)) output[key] = Number(value);
    else if (booleans.has(key)) output[key] = value === "true" || value === "1";
    else output[key] = value;
  }
  return output;
}
