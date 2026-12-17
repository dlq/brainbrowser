# SPDX-License-Identifier: AGPL-3.0-or-later
# One JSON request per line, over pipes only. The Rack cookie jar and all
# synthetic identities stay in this process.
require_relative "fixture"
require "json"

PANEL = "/userfiles/quality_control_panel"
def display(id)
  "/userfiles/#{id}/display?file_name=ramp#{id}.nii&viewer=scan&viewer_userfile_class=SingleFile"
end

def expect(response, status)
  raise "Expected #{status}, received #{response.status}" unless response.status == status
  raise "Unexpected response body" if status != 200 && !response.body.empty?
  response.body
end

def denied(client, id, params)
  expect(client.get(display(id)), 404)
  expect(client.post(PANEL, params.merge("file_ids" => [id])), 404)
end

def verify(client, reader)
  expect(client.get(display(2)), 401)
  client.env("fixture.user", reader)
  expect(client.post(PANEL, "file_ids" => [1]), 422)
  token = expect(client.get("/"), 200)[/name="authenticity_token" value="([^"]+)"/, 1]
  params = { "authenticity_token" => token }
  [4, 5].each { |id| denied(client, id, params) }

  # Test unmodified first. The original rescue block exposes the actual
  # exception only to admins. Never send that diagnostic to the browser.
  client.env("fixture.user", User.find_by!(login: "admin"))
  body = expect(client.post(PANEL, params.merge("file_ids" => [1])), 200)
  raise "Unexpected baseline" unless body.include?("ArgumentError") &&
    body.include?("absolute path") && body.include?("userfiles/_default_qc_panel.html.erb")
  client.env("fixture.user", reader)
  body = expect(client.post(PANEL, params.merge("file_ids" => [1])), 200)
  raise "Unexpected fallback" unless body.include?(".error_messages.qc_error") && !body.include?("data-url=")

  # Retry the same template, mapping just this fixed fallback to the
  # corresponding Action View partial. Do not change the CBRAIN checkout.
  PortalHelpers.module_eval do
    def render(options = {}, *args, &block)
      return super(partial: "userfiles/default_qc_panel") if options == { file: "userfiles/_default_qc_panel.html.erb" }
      super
    end
  end
  params
end

def dispatch(client, request)
  path = request.fetch("path")
  headers = {
    "HTTP_ACCEPT" => request["accept"], "HTTP_X_REQUESTED_WITH" => request["xhr"], "HTTP_X_CSRF_TOKEN" => request["token"]
  }
  response = case [request.fetch("method"), path]
    when ["GET", "/"], ["GET", display(1)], ["GET", display(2)], ["GET", display(3)]
      client.get(path, {}, headers)
    when ["POST", "/userfiles/quality_control"], ["POST", PANEL]
      client.post(path, request.fetch("body"), headers)
    else raise "Unexpected request"
  end
  expect(response, 200)
end

STDOUT.sync = true
Dir.mktmpdir("brainbrowser-qc-") do |tmp|
  ROOT = Pathname.new(tmp)
  views
  seed
  Dir.chdir(ROOT) do
    app = ActionDispatch::Session::CacheStore.new(ROUTES, cache: ActiveSupport::Cache::MemoryStore.new)
    client = Rack::Test::Session.new(ActionDispatch::Cookies.new(app), "portal.test")
    client.env("HTTPS", "on")
    params = verify(client, User.find_by!(login: "reader"))
    jquery = File.join(Gem.loaded_specs.fetch("jquery-rails").full_gem_path, "vendor/assets/javascripts")
    puts JSON.generate(jquery: jquery)
    STDIN.each_line do |line|
      puts JSON.generate(body: dispatch(client, JSON.parse(line)))
    end
    # File 2 was displayed via group access. Recheck after revoking its provider.
    SingleFile.find(2).update!(data_provider_id: 2)
    denied(client, 2, params)
  end
end
