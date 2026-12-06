/** A strategy parameter's value as text, by its field's type. */
import { formatPercent } from "../utils/percent";

/** A percent field's value to at most one decimal ("5%", "2.5%"), a number
 *  field's as it is, a boolean field's as on or off. */
export function formatParamValue(
  field: { type: "percent" | "number" | "boolean" },
  value: number | boolean,
): string {
  if (typeof value === "boolean") return value ? "on" : "off";
  return field.type === "percent"
    ? formatPercent(value, 1).replace(/\.0%$/, "%")
    : String(value);
}
