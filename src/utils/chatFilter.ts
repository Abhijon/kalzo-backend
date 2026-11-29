/** Block phone / email / WhatsApp / off-platform pay hints in chat bodies. */
export function offPlatformContact(body: string): boolean {
  return /(?:\+?\d[\s-]*){10,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|wa\.me|whatsapp|pay\s*(?:me|direct)/i.test(
    body,
  );
}
