import { useEffect, useState } from 'react';
import { FileText, ImageOff } from 'lucide-react';
import { mediaApi, isAbortError } from '../api';

interface SignedMediaImageProps {
  assetId: string;
  alt: string;
  mimeType?: string;
  caption?: string | null;
}

/** Resolves private contact-book attachments via short-lived signed URL (TTL 300s) */
export function SignedMediaImage({ assetId, alt, mimeType, caption }: SignedMediaImageProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    setUrl(null);
    mediaApi
      .getSignedUrl(assetId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setUrl(res.signed_url);
        }
      })
      .catch((err) => {
        if (!isAbortError(err) && !controller.signal.aborted) {
          setError(true);
        }
      });
    return () => controller.abort();
  }, [assetId]);

  if (mimeType === 'application/pdf') {
    return (
      <a
        href={url ?? '#'}
        target="_blank"
        rel="noreferrer"
        aria-disabled={!url}
        className="card"
        style={{
          padding: '10px 12px',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 13,
          color: 'var(--color-primary-dark)',
        }}
      >
        <FileText size={18} />
        <span>{caption || alt}</span>
      </a>
    );
  }

  return (
    <figure className="stack-2" style={{ margin: 0 }}>
      {url ? (
        <img
          src={url}
          alt={alt}
          style={{
            width: '100%',
            aspectRatio: '4 / 3',
            objectFit: 'cover',
            borderRadius: 12,
            border: '1px solid var(--color-border)',
          }}
          loading="lazy"
        />
      ) : error ? (
        <div
          style={{
            aspectRatio: '4 / 3',
            borderRadius: 12,
            border: '1px solid var(--color-border)',
            background: 'var(--color-surface-warm)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            fontSize: 12,
            color: 'var(--color-muted)',
          }}
        >
          <ImageOff size={20} />
          <span>簽名圖片暫時無法載入</span>
        </div>
      ) : (
        <div className="skeleton" style={{ aspectRatio: '4 / 3', borderRadius: 12 }} />
      )}
      {caption ? (
        <figcaption className="text-muted" style={{ fontSize: 12 }}>
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
