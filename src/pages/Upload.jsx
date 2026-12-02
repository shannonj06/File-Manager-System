import { useRef, useState } from "react";
import { Link } from "react-router-dom";

function UploadForm() {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file || uploading) return;

    setUploading(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/upload", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error || `Upload failed (${response.status})`);
        return;
      }

      alert("File uploaded!");
      setFile(null);
      inputRef.current.value = "";
    } catch {
      setError("Could not reach the server");
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="file"
          disabled={uploading}
          onChange={(e) => setFile(e.target.files[0] ?? null)}
        />
        <button type="submit" disabled={!file || uploading}>
          {uploading ? "Uploading..." : "Upload"}
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
      <p>
        <Link to="/files">My files</Link>
      </p>
    </>
  );
}

export default UploadForm;
