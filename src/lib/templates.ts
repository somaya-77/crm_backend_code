/** Placeholders available in message templates: {{name}} {{company}} {{agent}} {{tenant}} */
export function renderTemplate(
  body: string,
  vars: { name: string; company?: string | null; agent: string; tenant: string }
): string {
  const map: Record<string, string> = {
    name: vars.name,
    company: vars.company ?? "",
    agent: vars.agent,
    tenant: vars.tenant
  };
  return body
    .replace(/\{\{\s*(name|company|agent|tenant)\s*\}\}/g, (_m, k: string) => map[k] ?? "")
    .replace(/[ \t]{2,}/g, " ") // an empty {{company}} must not leave a double space
    .trim();
}
