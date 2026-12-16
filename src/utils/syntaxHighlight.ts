import hljs from 'highlight.js/lib/common';

const EXT_TO_LANG: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  py: 'python',
  go: 'go',
  rs: 'rust',
  cs: 'csharp',
  java: 'java',
  kt: 'kotlin',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'xml',
  htm: 'xml',
  xml: 'xml',
  svg: 'xml',
  vue: 'xml',
  md: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  sql: 'sql',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  ini: 'ini',
  toml: 'ini',
  dockerfile: 'dockerfile',
  makefile: 'makefile',
};

export function detectLanguage(filePath: string): string | null {
  const base = filePath.split(/[\\/]/).pop()?.toLowerCase() || '';
  if (base === 'dockerfile') return 'dockerfile';
  if (base === 'makefile') return 'makefile';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx === -1) return null;
  const ext = base.slice(dotIdx + 1);
  return EXT_TO_LANG[ext] || null;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function highlightLine(code: string, language: string | null): string {
  if (!code) return '&nbsp;';
  if (!language || code.length > 600) {
    return escapeHtml(code);
  }
  try {
    if (hljs.getLanguage(language)) {
      return hljs.highlight(code, { language, ignoreIllegals: true }).value;
    }
  } catch {
    // fallback
  }
  return escapeHtml(code);
}

/**
 * Highlights an entire multi-line file in a single highlight.js pass,
 * preserving multi-line comments and template strings across line boundaries.
 */
export function highlightLinesBlock(lines: string[], language: string | null): string[] {
  if (lines.length === 0) return [];
  const totalChars = lines.reduce((acc, l) => acc + l.length + 1, 0);
  if (!language || !hljs.getLanguage(language) || totalChars > 350_000) {
    return lines.map((l) => (l ? escapeHtml(l) : '&nbsp;'));
  }

  try {
    const rawHtml = hljs.highlight(lines.join('\n'), { language, ignoreIllegals: true }).value;
    const rawSplit = rawHtml.split('\n');
    const result: string[] = [];
    const openTags: string[] = [];
    const tagRe = /<\/?span(?:\s+[^>]*)?>/g;

    for (let i = 0; i < lines.length; i++) {
      const seg = rawSplit[i] ?? '';
      const prefix = openTags.join('');

      // Track open/close <span ...> tags in this line so every line is valid self-contained HTML
      let m: RegExpExecArray | null;
      tagRe.lastIndex = 0;
      while ((m = tagRe.exec(seg)) !== null) {
        const tag = m[0];
        if (tag.startsWith('</')) {
          openTags.pop();
        } else {
          openTags.push(tag);
        }
      }

      const suffix = '</span>'.repeat(openTags.length);
      const html = prefix + seg + suffix;
      result.push(html.length > 0 ? html : '&nbsp;');
    }
    return result;
  } catch {
    return lines.map((l) => highlightLine(l, language));
  }
}
