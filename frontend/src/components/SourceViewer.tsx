import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import type { SourceLine } from "../services/api";

export function SourceViewer({ path, lines, error, highlightLine }: {
  path: string | null;
  lines: SourceLine[];
  error: string;
  highlightLine?: number;
}) {
  if (!path) return <div className="empty-viewer">Select a file to inspect its source.</div>;
  if (error) return <div className="panel-error">{error}</div>;
  return (
    <div className="source-viewer">
      <div className="source-path">{path}</div>
      <div className="code-scroll">
        <SyntaxHighlighter
          language={languageForPath(path)}
          style={oneDark}
          showLineNumbers
          wrapLongLines={false}
          lineProps={(lineNumber) => ({
            style: lineNumber === highlightLine ? { background: "rgba(250, 204, 21, 0.18)", display: "block" } : { display: "block" },
          })}
          customStyle={{ margin: 0, minHeight: "100%", fontSize: 13, background: "#111827" }}
        >
          {lines.map((line) => line.text).join("\n")}
        </SyntaxHighlighter>
      </div>
    </div>
  );
}

function languageForPath(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  const map: Record<string, string> = {
    ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx", py: "python",
    java: "java", cs: "csharp", cpp: "cpp", c: "c", go: "go", rs: "rust",
    html: "markup", css: "css", json: "json", md: "markdown", yml: "yaml", yaml: "yaml",
  };
  return map[extension ?? ""] ?? "text";
}
