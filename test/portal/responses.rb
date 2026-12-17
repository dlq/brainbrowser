# SPDX-License-Identifier: AGPL-3.0-or-later
# Run only reviewed methods and templates from CBRAIN d47750c02. No Rails
# boot, disk-backed model, authentication, user file, or host configuration.
require "digest/sha1"
require "erb"
require "json"

def blob(id)
  body = IO.popen({"GIT_NO_LAZY_FETCH" => "1"},
    ["git", "--no-replace-objects", "-C", ARGV.fetch(0), "cat-file", "blob", id], &:read)
  abort "Missing or changed CBRAIN blob #{id}" unless
    Digest::SHA1.hexdigest("blob #{body.bytesize}\0" + body) == id
  body
end

# The fixed synthetic strings and tags in this process have no user input.
class String
  def html_safe
    self
  end
end
class Hash
  def to_html_attributes
    map { |name, value| %Q{#{name}="#{ERB::Util.h(value)}"} }.join(" ")
  end
end

class Replay
  # Line ranges include complete methods. Avoid running class-level Rails hooks.
  class_eval blob("f7c0ec6f388de0ac5cfa6ecc926e2af8d491b7ea").lines[931..992].join # quality_control_panel
  class_eval blob("090468665282b9c46c2e3ee4b1f36bd7dfe12d55").lines[81..114].join  # data_link
  class_eval blob("005074182e78899f93f8464c250766421aa1d075").lines[106..137].join # on_click_ajax_replace
  class_eval blob("4f04b770290b3f96b7dc78e9f08ae5911a2e5a75").lines[40..45].join # submit_button
  PANEL = ERB.new(blob("567cae07813100a2038acdd016dcebad7f701aae"), trim_mode: "-")
  DEFAULT = ERB.new(blob("8d19a85a51a07421bcebab435cb797c153717d7a"), trim_mode: "-")
  DISPLAY = ERB.new(blob("2e6c73bdb5ab6ca6a0e1eef85e9a422cc02cafd5"), trim_mode: "-")

  # All file and model calls resolve to local stand-ins, including the cache
  # lstat in data_link and the controller's check for a custom QC template.
  Rails = Struct.new(:root).new("/fixture")
  module File
    def self.exist?(_path)
      false
    end
  end
  class Pathname < Struct.new(:basename)
    def lstat
      self
    end
  end
  FileCollection = Class.new
  Viewer = Struct.new(:partial, :partial_path)
  class SingleFile < Struct.new(:id)
    def self.find_accessible_by_user(id, _user, access_requested:)
      raise unless access_requested == :read && [1, 2, 3].include?(id)
      new(id)
    end
    def self.descendants
      []
    end
    def self.file_name_pattern
      /\.nii$/
    end
    def self.class_viewers
      [Viewer.new("scan", "synthetic")]
    end
    def name
      "ramp#{id}.nii"
    end
    def view_path(_name)
      "missing"
    end
    def is_locally_synced?
      id != 3
    end
    def description
      ""
    end
    def cache_full_path
      Struct.new(:dirname).new("")
    end
    def get_tags_for_user(_user)
      Struct.new(:ids).new([])
    end
  end
  Userfile = SingleFile
  class User < Struct.new(:id)
    def self.find_by_login(_login)
      new(1)
    end
    def self.everyone
      new(2)
    end
    def available_tags
      self
    end
    def find_or_create_by(*)
      nil
    end
  end
  Group = User

  attr_reader :params, :current_user
  def extract_params_key(keys)
    keys.find { |key| params.key?(key) }
  end
  def t(key, *)
    raise "QC template error" if key.include?("qc_error")
    key
  end
  def hidden_field_tag(name, value)
    %Q{<input type="hidden" name="#{name}" value="#{value}">}
  end
  def submit_tag(value, options)
    %Q{<input type="submit" name="#{options.fetch(:name)}" value="#{value}">}
  end
  def link_to_userfile_if_accessible(file, *)
    file.name
  end
  def text_area_tag(*)
    ""
  end
  def options_from_collection_for_select(*)
    ""
  end
  def capture
    yield
  end
  def display_userfile_path(file, options)
    raise unless options[:viewer_userfile_class] == SingleFile && options[:file_name] == file.name
    "./userfiles/#{file.id}/display?viewer=#{options.fetch(:viewer)}"
  end
  def render(partial: nil, file: nil)
    case partial || file
    when "quality_control_panel" then PANEL.result(binding)
    when "userfiles/_default_qc_panel.html.erb" then DEFAULT.result(binding)
    when "synthetic" then '<section data-brainbrowser><output aria-live="off"></output></section>'
    else raise "Unexpected template"
    end
  end

  def panel(index, side, action = nil)
    @current_user = User.new(4)
    @params = {file_ids: [1, 2, 3], index: index.to_s, target: "qc_#{side}_panel"}
    @params[action] = true if action
    quality_control_panel
  end
  def display
    @viewer = SingleFile.class_viewers.first
    DISPLAY.result(binding)
  end
end

puts JSON.generate({
  left: Replay.new.panel(-1, :left),
  right: Replay.new.panel(0, :right),
  next: Replay.new.panel(0, :left, :next),
  previous: Replay.new.panel(1, :left, :previous),
  duplicate: Replay.new.panel(1, :right, :previous),
  forward: Replay.new.panel(0, :right, :next),
  unsynced: Replay.new.panel(1, :right, :next),
  viewer: Replay.new.display
})
