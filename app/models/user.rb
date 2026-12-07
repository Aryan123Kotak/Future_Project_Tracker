class User < ApplicationRecord
  has_secure_password
  has_many :sessions, dependent: :destroy

  normalizes :email_address, with: ->(e) { e.strip.downcase }

  validates :name, length: { maximum: 255 }

  def display_name
    name.presence || email_address
  end
end
