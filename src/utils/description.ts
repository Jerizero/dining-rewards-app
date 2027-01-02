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

/** Sanitizes venue descriptions for UI display by hiding boilerplate, stripping unmatched leading quotes, and fixing truncated ellipses. */
export function sanitizeVenueDescription(description?: string): string {
  let text = (description || '').trim();
  if (!text || isTemplateEchoDescription(text)) return '';

  // Strip unmatched leading double or curly opening quotes
  if (text.startsWith('"') && (text.match(/"/g)?.length ?? 0) % 2 === 1) {
    text = text.slice(1).trimStart();
  }
  if (text.startsWith('“') && (text.match(/“/g)?.length ?? 0) > (text.match(/”/g)?.length ?? 0)) {
    text = text.slice(1).trimStart();
  }

  // Collapse four or more trailing dots (e.g. "Kitchen....") to a single period
  if (/\.{4,}$/.test(text)) {
    text = text.replace(/\.{4,}$/, '.');
  } else if (text.endsWith('...')) {
    const body = text.slice(0, -3);
    const trimmedBody = body.trimEnd();
    if (/[.!?]["”']?$/.test(trimmedBody)) {
      text = trimmedBody;
    } else if (body.length >= 145) {
      // Hard 150-char slice: drop trailing partial word if slice did not end on whitespace
      let clean = /\S$/.test(body) && /\s/.test(body) ? body.replace(/\s+\S+$/, '') : body;
      clean = clean.replace(/[\s,;:–—\-("“']+$/, '');
      text = /[.!?]["”']?$/.test(clean) ? clean : `${clean}...`;
    } else {
      text = `${trimmedBody}...`;
    }
  }

  // Strip any remaining unmatched leading quote exposed after truncation cleanup
  if (text.startsWith('"') && (text.match(/"/g)?.length ?? 0) % 2 === 1) {
    text = text.slice(1).trimStart();
  }
  if (text.startsWith('“') && (text.match(/“/g)?.length ?? 0) > (text.match(/”/g)?.length ?? 0)) {
    text = text.slice(1).trimStart();
  }
  return text;
}
