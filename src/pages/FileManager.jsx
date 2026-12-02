import { useEffect, useState } from "react";

function FileManager() {
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    let ignore = false;

    async function loadFiles() {
      try {
        const response = await fetch("/api/files", { credentials: "include" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (!ignore) setLoadError(data.error || `Could not load files (${response.status})`);
          return;
        }
        if (!ignore) setFiles(data.files);
      } catch {
        if (!ignore) setLoadError("Could not reach the server");
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    loadFiles();
    return () => {
      ignore = true;
    };
  }, []);

  async function handleDelete(file) {
    if (!window.confirm(`Delete ${file.original_name}?`)) return;

    setDeletingId(file.id);
    setActionError("");
    try {
      const response = await fetch(`/api/files/${file.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setActionError(data.error || `Delete failed (${response.status})`);
        return;
      }
      setFiles((current) => current.filter((f) => f.id !== file.id));
    } catch {
      setActionError("Could not reach the server");
    } finally {
      setDeletingId(null);
    }
  }

  if (loading) return <p>Loading files...</p>;
  if (loadError) return <p role="alert">{loadError}</p>;
  if (files.length === 0) return <p>You haven't uploaded any files yet.</p>;

  return (
    <>
      {actionError && <p role="alert">{actionError}</p>}
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Size (bytes)</th>
            <th>Uploaded</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {files.map((file) => (
            <tr key={file.id}>
              <td>
                <a href={`/api/getfile/${file.id}`} download>
                  {file.original_name}
                </a>
              </td>
              <td>{file.size}</td>
              <td>{file.uploaded_at}</td>
              <td>
                <button
                  type="button"
                  onClick={() => handleDelete(file)}
                  disabled={deletingId === file.id}
                >
                  {deletingId === file.id ? "Deleting..." : "Delete"}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default FileManager;
