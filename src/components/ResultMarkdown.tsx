import { memo } from "react";
import Markdown from "react-markdown";

const phrasing = ["strong", "em", "code", "br"];
const blocks = [...phrasing, "p", "ul", "ol", "li", "pre", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "a"];

// Tasks can come from a user or a model. Keep HTML inert and never load embedded
// images. Compact labels inside buttons and summaries must not contain links.
export const ResultMarkdown = memo(function ResultMarkdown({ text, inline = false }: {
  text: string;
  inline?: boolean;
}) {
  const Tag = inline ? "span" : "div";
  if (!/[`*_[\n\\&<]/.test(text) && !/^\s*(?:[#>+-]|\d+[.)])/.test(text)) {
    return <Tag className="result-prose">{text}</Tag>;
  }
  return (
    <Tag className="result-prose">
      <Markdown
        allowedElements={inline ? phrasing : blocks}
        unwrapDisallowed
        components={{
          a: ({ href, children }) => href && /^https?:\/\//i.test(href)
            ? <a href={href} rel="noopener noreferrer" target="_blank">{children}</a>
            : <>{children}</>,
        }}
      >
        {text}
      </Markdown>
    </Tag>
  );
});
