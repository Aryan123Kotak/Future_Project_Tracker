namespace :user do
  desc "Create/update a user:  bin/rails 'user:create[email,password,name]'"
  task :create, [ :email, :password, :name ] => :environment do |_t, args|
    u = User.find_or_initialize_by(email_address: args[:email])
    u.name = args[:name].presence || u.name.presence || "User"
    u.password = args[:password]
    u.save!
    puts "Saved user #{u.email_address}"
  end

  desc "Reset a user's password:  bin/rails 'user:reset_password[email,newpass]'"
  task :reset_password, [ :email, :password ] => :environment do |_t, args|
    u = User.find_by!(email_address: args[:email])
    u.update!(password: args[:password])
    puts "Password reset for #{u.email_address}"
  end
end
