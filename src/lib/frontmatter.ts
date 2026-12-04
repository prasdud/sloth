export interface Frontmatter {
  id?: string;
  title?: string;
  body: string;
}

/**
 * Reads the small YAML subset Sloth Note exports (`id`, `title`, dates). Values
 * outside that subset are ignored rather than misread, and a document without
 * frontmatter is returned whole.
 */
export function parseFrontmatter(source: string): Frontmatter {
  const normalised = source.replace(/\r\n?/g, "\n");
  if (!normalised.startsWith("---\n")) {
    return { body: normalised };
  }

  const end = normalised.indexOf("\n---", 4);
  if (end === -1) {
    return { body: normalised };
  }

  const header = normalised.slice(4, end);
  const body = normalised.slice(end + 4).replace(/^\n+/, "");
  const result: Frontmatter = { body };

  for (const line of header.split("\n")) {
    const match = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;

    const key = match[1] ?? "";
    const value = unquote((match[2] ?? "").trim());
    if (key === "id" && value !== "") result.id = value;
    if (key === "title" && value !== "") result.title = value;
  }

  return result;
}

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}
