# Seeds an initial login so the app is usable immediately after deploy.
# Override with env vars (OWNER_EMAIL / OWNER_PASSWORD / OWNER_NAME).
email    = ENV.fetch("OWNER_EMAIL", "admin@example.com")
password = ENV.fetch("OWNER_PASSWORD", "changeme123")
name     = ENV.fetch("OWNER_NAME", "Admin")

user = User.find_or_initialize_by(email_address: email)
user.name = name
# Only (re)set the password on create, or when OWNER_PASSWORD is explicitly given.
user.password = password if user.new_record? || ENV["OWNER_PASSWORD"].present?
user.save!
puts "Seeded user: #{user.email_address}"
