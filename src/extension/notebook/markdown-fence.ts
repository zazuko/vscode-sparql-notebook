export interface MarkdownSection {
    type: 'markdown' | 'code';
    content: string;
    language?: string;
}

/**
 * Returns a CommonMark backtick fence string strictly longer than any consecutive
 * run of backticks appearing in `content` (minimum length 3), preventing
 * fence-breakout / Markdown injection.
 */
export function getSafeBacktickFence(content: string): string {
    let maxRun = 0;
    const matches = content.match(/`+/g);
    if (matches) {
        for (const run of matches) {
            if (run.length > maxRun) {
                maxRun = run.length;
            }
        }
    }
    return '`'.repeat(Math.max(3, maxRun + 1));
}

/**
 * Wraps `content` in a fenced Markdown code block using a dynamically sized
 * backtick fence so content containing triple backticks cannot close the block early.
 */
export function wrapInFencedCodeBlock(content: string, language: string = ''): string {
    const safeLanguage = language.replace(/[`\r\n]/g, '').trim();
    const fence = getSafeBacktickFence(content);
    return `${fence}${safeLanguage}\n${content}\n${fence}`;
}

/**
 * Parses Markdown content into markup and executable (`sparql` / `shacl`) code sections,
 * supporting CommonMark variable-length backtick fences (3+ backticks) so blocks
 * containing nested triple backticks round-trip without splitting.
 */
export function parseMarkdownSections(content: string): MarkdownSection[] {
    const sections: MarkdownSection[] = [];
    const lines = content.split(/\r?\n/);

    let currentMarkdown: string[] = [];
    let currentCode: string[] = [];
    let inCodeBlock = false;
    let codeLanguage = '';
    let openFenceLength = 0;

    for (const line of lines) {
        if (!inCodeBlock) {
            const codeFenceStart = line.match(/^(`{3,})(\w*)\s*$/i);
            if (codeFenceStart) {
                if (currentMarkdown.length > 0) {
                    const markdownContent = currentMarkdown.join('\n').trim();
                    if (markdownContent) {
                        sections.push({
                            type: 'markdown',
                            content: markdownContent,
                        });
                    }
                    currentMarkdown = [];
                }

                inCodeBlock = true;
                openFenceLength = codeFenceStart[1].length;
                codeLanguage = codeFenceStart[2].toLowerCase();
                currentCode = [];
            } else {
                currentMarkdown.push(line);
            }
        } else {
            const codeFenceEnd = line.match(/^(`{3,})\s*$/);
            if (codeFenceEnd && codeFenceEnd[1].length >= openFenceLength) {
                const codeContent = currentCode.join('\n');

                if (codeLanguage === 'sparql' || codeLanguage === 'shacl') {
                    sections.push({
                        type: 'code',
                        content: codeContent,
                        language: codeLanguage,
                    });
                } else {
                    const fence = '`'.repeat(openFenceLength);
                    const fencedCode = `${fence}${codeLanguage}\n${codeContent}\n${fence}`;
                    sections.push({
                        type: 'markdown',
                        content: fencedCode,
                    });
                }

                inCodeBlock = false;
                codeLanguage = '';
                openFenceLength = 0;
                currentCode = [];
            } else {
                currentCode.push(line);
            }
        }
    }

    if (inCodeBlock) {
        const fence = '`'.repeat(openFenceLength);
        const unclosedBlock = `${fence}${codeLanguage}\n${currentCode.join('\n')}`;
        currentMarkdown.push(unclosedBlock);
    }

    if (currentMarkdown.length > 0) {
        const markdownContent = currentMarkdown.join('\n').trim();
        if (markdownContent) {
            sections.push({
                type: 'markdown',
                content: markdownContent,
            });
        }
    }

    return sections;
}
