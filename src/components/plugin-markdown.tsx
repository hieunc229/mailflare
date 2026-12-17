"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * A plugin's page text (its README). It comes from a public list, so it is untrusted: raw HTML is dropped, images are
 * not loaded and links open in a new tab.
 */
export function PluginMarkdown({ content }: { content: string }) {
	return (
		<div className="break-words text-sm text-fg-body">
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				skipHtml
				components={{
					img: () => null,
					h1: ({ children }) => <h2 className="mb-2 mt-5 text-lg font-semibold text-fg">{children}</h2>,
					h2: ({ children }) => <h2 className="mb-2 mt-5 text-lg font-semibold text-fg">{children}</h2>,
					h3: ({ children }) => <h3 className="mb-2 mt-4 text-base font-semibold text-fg">{children}</h3>,
					h4: ({ children }) => <h4 className="mb-2 mt-4 text-sm font-semibold text-fg">{children}</h4>,
					p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
					ul: ({ children }) => <ul className="mb-3 ml-5 list-disc space-y-1">{children}</ul>,
					ol: ({ children }) => <ol className="mb-3 ml-5 list-decimal space-y-1">{children}</ol>,
					a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="text-fg underline hover:no-underline">{children}</a>,
					code: ({ children }) => <code className="rounded-sm bg-surface-muted px-1 py-0.5 font-mono text-xs">{children}</code>,
					pre: ({ children }) => <pre className="mb-3 overflow-x-auto rounded-md bg-surface-muted p-3 font-mono text-xs">{children}</pre>,
					table: ({ children }) => <div className="mb-3 overflow-x-auto"><table className="w-full border-collapse text-left">{children}</table></div>,
					th: ({ children }) => <th className="border-b border-line px-2 py-1 font-medium text-fg">{children}</th>,
					td: ({ children }) => <td className="border-b border-line px-2 py-1 align-top">{children}</td>,
				}}
			>
				{content}
			</ReactMarkdown>
		</div>
	);
}
