export function prepareSkillDocument(source: string) {
  const withoutFrontmatter = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trimStart();

  return withoutFrontmatter.replace(/^#\s+[^\r\n]+\r?\n/, '').trimStart();
}
