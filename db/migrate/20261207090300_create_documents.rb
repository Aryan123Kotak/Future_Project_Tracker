class CreateDocuments < ActiveRecord::Migration[8.1]
  def change
    create_table :documents do |t|
      t.string :path, null: false
      t.jsonb :data, null: false, default: {}

      t.timestamps
    end
    add_index :documents, :path, unique: true
  end
end
