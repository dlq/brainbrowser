# SPDX-License-Identifier: AGPL-3.0-or-later
# A disposable slice of CBRAIN d47750c02. Never load the host's application,
# environment, initializers, routes outside userfiles or database settings.
require "action_controller"
require "action_view"
require "active_record"
require "digest/sha1"
require "rack/test"
require "tmpdir"

def blob(id, *ranges)
  source = IO.popen({"GIT_NO_LAZY_FETCH" => "1"},
    ["git", "--no-replace-objects", "-C", ARGV.fetch(0), "cat-file", "blob", id], &:read)
  abort "Missing or changed Git blob #{id}" unless
    Digest::SHA1.hexdigest("blob #{source.bytesize}\0" + source) == id
  return source if ranges.empty?
  ranges.map { |range| source.lines[(range.first-1)..(range.last-1)].join }.join
end

ActiveRecord::Base.establish_connection(adapter: "sqlite3", database: ":memory:")
ActiveRecord::Schema.verbose = false
ActiveRecord::Schema.define do
  create_table(:users) { |t| t.string :login }
  create_table(:tags) { |t| t.string :name; t.integer :user_id, :group_id }
  create_table(:data_providers) { |t| t.integer :user_id, :group_id }
  create_table :userfiles do |t|
    t.string :name, :type, :description
    t.integer :user_id, :group_id, :data_provider_id
    t.boolean :group_writable, default: false
  end
end

class Tag < ActiveRecord::Base; end
class Group
  def self.public_group_ids = [3]
  def self.everyone = Struct.new(:id).new(3)
end
class User < ActiveRecord::Base
  def has_role?(role) = role == :admin_user && login == "admin"
  def available_tags = Tag.all
  def group_ids = [2]
  def viewable_group_ids = group_ids | Group.public_group_ids
end
class DataProvider < ActiveRecord::Base
  belongs_to :user
  # ResourceAccess::ClassMethods.find_all_accessible_by_user
  singleton_class.class_eval blob("f93ba9b8817fa5e5419aa7a64b00e4abf74bd7de", 84..101)
end
class Userfile < ActiveRecord::Base
  # accessible_for_user, find_accessible_by_user, restrict_access_on_query
  class_eval blob("705959a19c36b5720a6273fefab3c16c606bdc6a", 347..418)
end
class FileCollection < Userfile; end
class SingleFile < Userfile
  Viewer = Struct.new(:partial, :partial_path, :errors) do
    def apply_conditions(file) = nil
  end
  def self.file_name_pattern = /\.nii$/
  def self.class_viewers = [Viewer.new("scan", "userfiles/synthetic", [])]
  def self.find_viewer(name) = class_viewers.find { |v| v.partial == name }
  def cache_full_path = ROOT.join(name)
  def view_path(partial) = "no_plugin/#{partial}"
  def is_locally_synced? = true
  def get_tags_for_user(user) = Tag.none
end

def seed
  owner = User.create!(login: "admin")
  reader = User.create!(login: "reader")
  visible = DataProvider.create!(user: owner, group_id: 2)
  hidden = DataProvider.create!(user: owner, group_id: 4)
  # Owner, shared group, public group, inaccessible group, inaccessible provider.
  [[reader, 4, hidden], [owner, 2, visible], [owner, 3, visible],
   [owner, 4, visible], [owner, 2, hidden]].each.with_index(1) do |(user, group, provider), id|
    file = SingleFile.create!(name: "ramp#{id}.nii", user_id: user.id, group_id: group, data_provider_id: provider.id)
    file.cache_full_path.write("") # data_link checks lstat
  end
  raise unless Userfile.accessible_for_user(reader, access_requested: :write).ids == [1]
  raise unless Userfile.accessible_for_user(reader, access_requested: :read).order(:id).ids == [1, 2, 3]
end

Hash.class_eval blob("6df72f4067435541145eb802b22d8cbbd909e56c", 54..60) # to_html_attributes
module PortalHelpers
  module_eval blob("4f04b770290b3f96b7dc78e9f08ae5911a2e5a75", 41..46, 106..152) # submit_button, ajax_form_tag
  module_eval blob("005074182e78899f93f8464c250766421aa1d075", 51..84, 107..138) # ajax_element, on_click_ajax_replace
  module_eval blob("1b328ef55c160ac9e37acc08402d3804ee14e642", 30..98) # options_setup
  module_eval blob("090468665282b9c46c2e3ee4b1f36bd7dfe12d55", 82..115) # data_link
  def title(text) = nil
  def link_to_userfile_if_accessible(file, *) = file.name
  def t(key, *) = key
end

ROUTES = ActionDispatch::Routing::RouteSet.new
ROUTES.draw do
  instance_eval blob("30dd0e30d9ca8c1d397bd53ff2a633773fb420db", 138..162)
  get "/" => "userfiles#start"
  get "/userfiles/6/review/:part" => "userfiles#review", constraints: { part: /image|record/ }
end

class UserfilesController < ActionController::Base
  include ROUTES.url_helpers
  helper ROUTES.url_helpers, PortalHelpers
  helper_method :current_user
  self.allow_forgery_protection = true
  protect_from_forgery with: :exception
  rescue_from(ActiveRecord::RecordNotFound) { head :not_found }
  rescue_from(ActionController::InvalidAuthenticityToken) { head :unprocessable_content }

  # The initial form is synthetic. Rails creates and checks its CSRF token.
  def start
    render inline: <<~ERB
      <%= form_tag quality_control_userfiles_path do %>
        <% [1, 2, 3].each do |id| %><%= hidden_field_tag "file_ids[]", id %><% end %>
        <%= submit_tag "Start QC" %>
      <% end %>
      <% if request.get_header("fixture.review") %>
        <%= form_tag quality_control_userfiles_path do %>
          <%= hidden_field_tag "file_ids[]", 6 %>
          <%= submit_tag "Open finding" %>
        <% end %>
      <% end %>
    ERB
  end

  # A trial plugin, separate from the pinned display and QC actions.
  # Never take a path, user or file identity from an untrusted finding.
  def review
    response.headers["Cache-Control"] = "private, no-store"
    root = request.get_header("fixture.review")
    return head(:not_found) unless root
    Userfile.find_accessible_by_user(6, current_user, access_requested: :read)
    name, type = params[:part] == "image" ? ["scan.nii", "application/octet-stream"] : ["finding.json", "application/json"]
    send_data root.join(name).binread, type: type, disposition: "inline"
  end

  # before_action, display, quality_control, quality_control_panel
  class_eval blob("f7c0ec6f388de0ac5cfa6ecc926e2af8d491b7ea", 34..34, 346..409, 928..993)

  private
  def current_user = request.get_header("fixture.user")
  def access_denied = head(:unauthorized)
  class_eval blob("af1fdf99801ff7ed59ebb2360fa5884b3b59c01f", 22..24, 57..59, 75..77)
  class_eval blob("acca6641415ed6a471cd5d3bb502c2c89ce480c2", 465..467) # extract_params_key
  class_eval blob("f7c0ec6f388de0ac5cfa6ecc926e2af8d491b7ea", 2009..2040) # userfile_for_viewer
end

def views
  views = ROOT.join("views")
  views.mkdir
  views.join("layouts").mkdir
  views.join("layouts/page.html.erb").write(<<~ERB)
    <!doctype html><html lang="en"><head><meta charset="utf-8">
    <%= csrf_meta_tags %>
    <link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/host.css">
    </head><body id="cbrain">
    <div id="cbrain-loading-templates" hidden><div class="loading-progress"><span>Loading</span></div></div>
    <%= yield %>
    <script src="/jquery.js"></script><script src="/ui.js"></script><script src="/jquery_ujs.js"></script>
    <script src="/chosen.js"></script><script src="/cbrain.js"></script>
    <script type="module" src="/<%= @filelist == ['6'] ? 'review' : 'host' %>.mjs"></script>
    </body></html>
  ERB
  templates = views.join("userfiles")
  templates.mkdir
  templates.join("quality_control.html.erb").write(blob("e0629b1c24c19776ba40f788de661571de5c7a0f"))
  templates.join("_quality_control_panel.html.erb").write(blob("567cae07813100a2038acdd016dcebad7f701aae"))
  templates.join("_default_qc_panel.html.erb").write(blob("8d19a85a51a07421bcebab435cb797c153717d7a"))
  templates.join("display.html.erb").write(blob("2e6c73bdb5ab6ca6a0e1eef85e9a422cc02cafd5"))
  templates.join("_synthetic.html.erb").write(<<~ERB)
    <section data-brainbrowser="<%= @userfile.id %>"><output aria-live="off"></output></section>
  ERB
  UserfilesController.append_view_path(views.to_s)
  UserfilesController.layout "page", only: :quality_control
  UserfilesController.const_set(:Rails, Struct.new(:root, :env).new(ROOT, "test"))
end
