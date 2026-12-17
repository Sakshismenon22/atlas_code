import { useEffect, useState } from "react";
import { listFiles, type RepoMetadata, type TreeEntry } from "../services/api";

interface Props {
  repository: RepoMetadata;
  onSelect: (path: string) => void;
  selectedPath: string | null;
}

function TreeNode({ entry, repositoryId, onSelect, selectedPath, depth }: {
  entry: TreeEntry;
  repositoryId: string;
  onSelect: (path: string) => void;
  selectedPath: string | null;
  depth: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<TreeEntry[]>(entry.children ?? []);
  const [loading, setLoading] = useState(false);

  async function toggleDirectory() {
    if (!expanded && children.length === 0) {
      setLoading(true);
      try {
        setChildren(await listFiles(repositoryId, entry.path));
      } finally {
        setLoading(false);
      }
    }
    setExpanded(!expanded);
  }

  if (entry.type === "directory") {
    return (
      <div>
        <button className="tree-row" style={{ paddingLeft: 8 + depth * 14 }} onClick={toggleDirectory}>
          <span>{expanded ? "▾" : "▸"}</span>
          <span className="folder-icon">▰</span>
          <span>{entry.name}</span>
        </button>
        {loading && <div className="tree-loading" style={{ paddingLeft: 30 + depth * 14 }}>Loading...</div>}
        {expanded && children.map((child) => (
          <TreeNode key={child.path} entry={child} repositoryId={repositoryId} onSelect={onSelect} selectedPath={selectedPath} depth={depth + 1} />
        ))}
      </div>
    );
  }
  return (
    <button
      className={`tree-row ${selectedPath === entry.path ? "selected" : ""}`}
      style={{ paddingLeft: 24 + depth * 14 }}
      onClick={() => onSelect(entry.path)}
    >
      <span className="file-icon">◇</span>
      <span>{entry.name}</span>
    </button>
  );
}

export function FileTree({ repository, onSelect, selectedPath }: Props) {
  const [entries, setEntries] = useState<TreeEntry[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    listFiles(repository.repositoryId).then(setEntries).catch((err) => setError(err.message));
  }, [repository.repositoryId]);

  if (error) return <div className="panel-error">{error}</div>;
  return (
    <div className="file-tree">
      {entries.map((entry) => (
        <TreeNode key={entry.path} entry={entry} repositoryId={repository.repositoryId} onSelect={onSelect} selectedPath={selectedPath} depth={0} />
      ))}
    </div>
  );
}
