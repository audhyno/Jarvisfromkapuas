import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface FormattedMarkdownProps {
  text: string;
}

function renderInlineFormatting(line: string): React.ReactNode[] {
  // Split by inline code `...` and bold **...**
  const parts = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 mx-0.5 text-xs font-mono rounded bg-[#0a0e17] text-blue-300 border border-white/10"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-[#f8fafc]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-white/10 bg-[#0a0e17]">
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#111827] border-b border-white/[0.08] text-xs text-slate-400">
        <span className="font-mono uppercase tracking-wider text-[11px] text-slate-400">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#1a2234] hover:bg-[#222f46] text-slate-200 transition-colors text-[11px]"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-400">Tersalin</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3 text-slate-400" />
              <span>Salin Kode</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3.5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const FormattedMarkdown: React.FC<FormattedMarkdownProps> = ({ text }) => {
  if (!text) return null;

  // Split text by fenced code blocks ```lang ... ```
  const segments = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-3 text-sm leading-[1.68] text-[#f8fafc]">
      {segments.map((segment, segIdx) => {
        if (segment.startsWith('```') && segment.endsWith('```')) {
          const lines = segment.slice(3, -3).trim().split('\n');
          const firstLine = lines[0]?.trim() || '';
          const hasLang = /^[a-zA-Z0-9_-]+$/.test(firstLine);
          const lang = hasLang ? firstLine : 'snippet';
          const codeContent = hasLang ? lines.slice(1).join('\n') : lines.join('\n');
          return <CodeBlock key={segIdx} language={lang} code={codeContent} />;
        }

        const paragraphs = segment
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean);

        return (
          <React.Fragment key={segIdx}>
            {paragraphs.map((block, bIdx) => {
              const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
              if (lines.length === 0) return null;

              // Check if block is a heading
              if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
                const headingText = lines[0].replace(/^#{1,3}\s+/, '');
                return (
                  <h3
                    key={bIdx}
                    className="text-base font-semibold text-[#f8fafc] pt-2 tracking-tight"
                  >
                    {renderInlineFormatting(headingText)}
                  </h3>
                );
              }

              // Check if all lines in block are bullet points or numbered items
              const isList = lines.every(
                (l) => /^([•\-*]|\d+\.)\s+/.test(l)
              );

              if (isList) {
                return (
                  <ul key={bIdx} className="space-y-1.5 pl-1">
                    {lines.map((item, iIdx) => {
                      const cleanItem = item.replace(/^([•\-*]|\d+\.)\s+/, '');
                      return (
                        <li
                          key={iIdx}
                          className="flex items-start gap-2.5 text-slate-200 leading-[1.65]"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-2 w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0"
                          />
                          <span className="flex-1">
                            {renderInlineFormatting(cleanItem)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                );
              }

              // Mixed paragraph (may have a title line + bullets)
              return (
                <div key={bIdx} className="space-y-1.5">
                  {lines.map((line, lIdx) => {
                    if (/^#{1,3}\s+/.test(line)) {
                      return (
                        <h4
                          key={lIdx}
                          className="text-sm font-semibold text-[#f8fafc] pt-1"
                        >
                          {renderInlineFormatting(line.replace(/^#{1,3}\s+/, ''))}
                        </h4>
                      );
                    }
                    if (/^([•\-*]|\d+\.)\s+/.test(line)) {
                      const cleanBullet = line.replace(/^([•\-*]|\d+\.)\s+/, '');
                      return (
                        <div
                          key={lIdx}
                          className="flex items-start gap-2.5 pl-1 text-slate-200 leading-[1.65]"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-2 w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0"
                          />
                          <span className="flex-1">
                            {renderInlineFormatting(cleanBullet)}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <p key={lIdx} className="text-slate-200 leading-[1.68]">
                        {renderInlineFormatting(line)}
                      </p>
                    );
                  })}
                </div>
              );
            })}
          </React.Fragment>
        );
      })}
    </div>
  );
};
