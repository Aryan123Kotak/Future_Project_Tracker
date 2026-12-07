Rails.application.routes.draw do
  # Session-only auth (Rails 8 auth generator; password reset removed).
  resource :session, only: [ :new, :create, :destroy ]

  # Key/value store backing the dashboard's storage layer. Logical paths
  # contain slashes (e.g. "projects/default/inputs"), so use a glob segment.
  get    "/db/*doc_path", to: "documents#show",    format: false
  put    "/db/*doc_path", to: "documents#update",  format: false
  delete "/db/*doc_path", to: "documents#destroy", format: false

  # Health check for Railway.
  get "up" => "rails/health#show", as: :rails_health_check

  # The dashboard is the whole app.
  root "dashboard#show"
end
