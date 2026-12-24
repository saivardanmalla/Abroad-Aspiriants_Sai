import { useEffect, useState } from "react";
import { Download, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canPreview } from "@/lib/documents";
import { downloadBackendDocument, fetchDocumentFileBlob } from "@/lib/document-api";
import { getFileData } from "@/lib/file-cache";
import type { StudentDocument } from "@/lib/types";

export function DocumentPreview({ doc }: { doc: StudentDocument }) {
  const localData = getFileData(doc.id);
  const [remoteUrl, setRemoteUrl] = useState<string | null>(null);
  const [remoteMime, setRemoteMime] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (localData || !doc.backendId || doc.hasFile === false) {
      setRemoteUrl(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setRemoteUrl(null);

    void fetchDocumentFileBlob(doc.backendId, false)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.url);
          return;
        }
        createdUrl = res.url;
        setRemoteUrl(res.url);
        setRemoteMime(res.mimeType);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load document preview.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [doc.backendId, doc.hasFile, localData]);

  const data = localData || remoteUrl;
  const effectiveMime = remoteMime || doc.fileType || "";
  const previewable = canPreview(effectiveMime, doc.fileName);
  const isImage =
    effectiveMime.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif)$/i.test(doc.fileName || "");
  const isPdf = effectiveMime === "application/pdf" || /\.pdf$/i.test(doc.fileName || "");

  function download() {
    if (localData) {
      const a = document.createElement("a");
      a.href = localData;
      a.download = doc.fileName || `${doc.type}.pdf`;
      a.click();
      return;
    }
    if (doc.backendId) {
      void downloadBackendDocument(doc.backendId, doc.fileName || `${doc.type}.pdf`);
    }
  }

  if (!doc.fileName && !doc.backendId) {
    return (
      <div className="flex h-56 flex-col items-center justify-center rounded-lg bg-secondary/50 text-sm text-muted-foreground">
        No file uploaded yet
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-lg bg-secondary/50 text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin text-primary" />
        <span>Loading document from secure storage…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 text-center">
        <p className="text-sm font-medium text-destructive">Preview unavailable</p>
        <p className="text-xs text-muted-foreground">{error}</p>
        {doc.backendId && (
          <Button size="sm" variant="outline" className="mt-2" onClick={download}>
            <Download className="size-4" /> Try download
          </Button>
        )}
      </div>
    );
  }

  if (!data || !previewable) {
    return (
      <div className="flex h-56 flex-col items-center justify-center gap-3 rounded-lg bg-secondary/50">
        <p className="text-sm font-medium">Preview unavailable</p>
        <p className="text-micro text-muted-foreground">{doc.fileName || doc.name}</p>
        {(data || doc.backendId) && (
          <Button size="sm" variant="outline" onClick={download}>
            <Download className="size-4" /> Download document
          </Button>
        )}
      </div>
    );
  }

  if (isImage) {
    return (
      <div className="space-y-2">
        <div className="overflow-hidden rounded-lg border bg-secondary/30">
          <img src={data} alt={doc.fileName || doc.name} className="max-h-[420px] w-full object-contain" />
        </div>
        <div className="flex justify-end gap-2">
          <Button asChild size="xs" variant="outline">
            <a href={data} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-3.5" /> Open full size
            </a>
          </Button>
        </div>
      </div>
    );
  }

  if (isPdf) {
    return (
      <div className="space-y-2">
        <iframe
          title={doc.fileName || doc.name}
          src={data}
          className="h-[420px] w-full rounded-lg border bg-card"
        />
        <div className="flex justify-end gap-2">
          <Button asChild size="xs" variant="outline">
            <a href={data} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-3.5" /> Open in new tab
            </a>
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
