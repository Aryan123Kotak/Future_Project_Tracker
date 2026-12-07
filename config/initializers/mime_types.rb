# Ensure the PWA manifest is served with the correct content type by the
# static file server (Rack::Files uses Rack::Mime, not Rails' Mime::Type).
Rack::Mime::MIME_TYPES[".webmanifest"] = "application/manifest+json"
