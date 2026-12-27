import { text } from "./format";
import type { Row } from "./types";

const normalize = (value: unknown) => text(value).toLowerCase().trim().replace(/\s+/g, " ");
const phoneDigits = (value: unknown) => text(value).replace(/\D/g, "");
const localPhone = (value: unknown) => phoneDigits(value).replace(/^91(?=\d{10}$)/, "");
export const cropFarmerMatches = (farmer: Row, query: string) =>
  (/^[+\d()\s-]+$/.test(query) &&
    !!localPhone(query) &&
    localPhone(farmer.phone).includes(localPhone(query))) ||
  normalize(query)
    .split(" ")
    .every(
      (part) =>
        [farmer.name, farmer.village, farmer.phone].some((v) => normalize(v).includes(part)) ||
        (/^[+\d()-]+$/.test(part) &&
          !!phoneDigits(part) &&
          phoneDigits(farmer.phone).includes(phoneDigits(part))),
    );
