# JSON key/value store that backs the dashboard's client-side storage
# adapter (js/storage.js). The browser calls:
#   GET    /db/<path>   -> { exists, data }
#   PUT    /db/<path>   -> stores the posted JSON object
#   DELETE /db/<path>   -> removes it
# All actions require authentication. CSRF is enforced; the client sends
# the token in the X-CSRF-Token header (see layout + storage.js).
class DocumentsController < ApplicationController
  def show
    doc = Document.find_by(path: doc_path)
    if doc
      render json: { exists: true, data: doc.data }
    else
      render json: { exists: false, data: nil }
    end
  end

  def update
    doc = Document.find_or_initialize_by(path: doc_path)
    doc.data = parsed_body
    doc.save!
    render json: { ok: true }
  end

  def destroy
    Document.where(path: doc_path).delete_all
    render json: { ok: true }
  end

  private

  def doc_path
    params[:doc_path].to_s
  end

  def parsed_body
    raw = request.raw_post
    raw.present? ? JSON.parse(raw) : {}
  rescue JSON::ParserError
    {}
  end
end
