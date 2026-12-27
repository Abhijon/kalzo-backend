import { findPhoneNumbersInText } from "libphonenumber-js";

const normalize = (text: string) =>
  text
    .normalize("NFKC")                                    // full-width digits
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")          // invisible characters
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966)) // Hindi digits
    .replace(/(?<=\d)[\s._*|()\-]+(?=\d)/g, " ")          // odd separators
    .replace(/(?<=\p{L})(?=\d)|(?<=\d)(?=\p{L})/gu, " "); // digits glued to words

export const hasPhoneNumber = (text: string) =>
  findPhoneNumbersInText(normalize(text), "IN").length > 0;