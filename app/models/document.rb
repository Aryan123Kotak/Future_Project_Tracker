# Generic JSON key/value document. Backs the dashboard's storage layer:
# one row per logical path (e.g. "projects/default/inputs"), payload in :data.
class Document < ApplicationRecord
  validates :path, presence: true, uniqueness: true
end
