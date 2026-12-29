const TEMPLATE_ECHO_RE = /\boffering signature .+ fare\.\s*Rated\s+\d/i;

/** Returns true for synthetic catalog boilerplate descriptions that echo name, neighborhood, cuisine, and rating. */
export function isTemplateEchoDescription(description?: string): boolean {
  return TEMPLATE_ECHO_RE.test(description || '');
}

/** Returns trimmed editorial description, or empty string when missing or boilerplate template echo. */
export function getEditorialDescription(description?: string): string {
  if (!description || isTemplateEchoDescription(description)) return '';
  return description.trim();
}
