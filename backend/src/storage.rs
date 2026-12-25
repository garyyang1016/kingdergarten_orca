use std::path::{Component, Path, PathBuf};
use tokio::fs;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Visibility {
    Public,
    Private,
}

impl Visibility {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Public => "public",
            Self::Private => "private",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "public" => Some(Self::Public),
            "private" => Some(Self::Private),
            _ => None,
        }
    }
}

/// StorageBackend abstraction (local filesystem now; future S3/R2 compatible).
pub trait StorageBackend: Send + Sync {
    fn driver_name(&self) -> &'static str;
    fn put(
        &self,
        visibility: Visibility,
        storage_key: &str,
        data: &[u8],
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<(), String>> + Send + '_>>;
    fn get(
        &self,
        visibility: Visibility,
        storage_key: &str,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Vec<u8>, String>> + Send + '_>>;
}

pub struct LocalStorageBackend {
    base_dir: PathBuf,
}

impl LocalStorageBackend {
    pub fn new(base_dir: PathBuf) -> Self {
        Self { base_dir }
    }

    pub fn resolve_safe_path(&self, visibility: Visibility, storage_key: &str) -> Result<PathBuf, String> {
        if !is_safe_storage_key(storage_key) {
            return Err("invalid storage key".to_string());
        }
        let dir = self.base_dir.join(visibility.as_str());
        let joined = dir.join(storage_key);

        // Verify normalized path remains strictly inside `dir`
        for comp in Path::new(storage_key).components() {
            match comp {
                Component::Normal(_) => {}
                _ => return Err("path traversal detected".to_string()),
            }
        }
        if joined.parent() != Some(dir.as_path()) {
            return Err("path escapes storage root".to_string());
        }
        Ok(joined)
    }
}

impl StorageBackend for LocalStorageBackend {
    fn driver_name(&self) -> &'static str {
        "local"
    }

    fn put(
        &self,
        visibility: Visibility,
        storage_key: &str,
        data: &[u8],
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<(), String>> + Send + '_>> {
        let target = self.resolve_safe_path(visibility, storage_key);
        let bytes = data.to_vec();
        Box::pin(async move {
            let path = target?;
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)
                    .await
                    .map_err(|e| format!("failed to create storage directory: {e}"))?;
            }
            fs::write(&path, &bytes)
                .await
                .map_err(|e| format!("failed to write uploaded file: {e}"))
        })
    }

    fn get(
        &self,
        visibility: Visibility,
        storage_key: &str,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Result<Vec<u8>, String>> + Send + '_>> {
        let target = self.resolve_safe_path(visibility, storage_key);
        Box::pin(async move {
            let path = target?;
            fs::read(&path)
                .await
                .map_err(|e| format!("failed to read file: {e}"))
        })
    }
}

/// Validates storage key has only safe filename characters and no path separators or traversal.
pub fn is_safe_storage_key(key: &str) -> bool {
    if key.is_empty() || key.len() > 128 {
        return false;
    }
    if key.contains('/') || key.contains('\\') || key.contains("..") || key.starts_with('.') {
        return false;
    }
    key.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
}

/// Detects MIME type and safe extension from file magic bytes (ignores client Content-Type).
pub fn detect_allowed_mime(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some(("image/jpeg", "jpg"));
    }
    if bytes.len() >= 8
        && bytes[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    {
        return Some(("image/png", "png"));
    }
    if bytes.len() >= 6 && (&bytes[0..6] == b"GIF87a" || &bytes[0..6] == b"GIF89a") {
        return Some(("image/gif", "gif"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    if bytes.len() >= 5 && &bytes[0..5] == b"%PDF-" {
        return Some(("application/pdf", "pdf"));
    }
    None
}

/// Generates a random UUID-based storage key with the verified extension.
pub fn make_storage_key(ext: &str) -> String {
    format!("{}.{}", Uuid::now_v7(), ext)
}

/// Sanitizes an uploaded filename for display and Content-Disposition headers.
pub fn sanitize_original_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("file");
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && *c != '"' && *c != ';' && *c != '\\' && *c != '/')
        .take(200)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "file".to_string()
    } else {
        trimmed.to_string()
    }
}
