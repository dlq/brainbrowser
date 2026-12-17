# SPDX-License-Identifier: AGPL-3.0-or-later
# One JSON request per line, over pipes only. The Rack cookie jar and all
# synthetic identities stay in this process.
require_relative "fixture"
require "base64"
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

REVIEW = %w[/userfiles/6/review/image /userfiles/6/review/record].freeze

def deny_review(client, params)
  denied(client, 6, params)
  REVIEW.each { |path| expect(client.get(path), 404) }
end

def prepare_review(client, folder, params)
  client.env("fixture.review", folder)
  file = SingleFile.create!(name: "ramp6.nii", user_id: User.find_by!(login: "admin").id,
                            group_id: 4, data_provider_id: 1)
  file.cache_full_path.write("")
  deny_review(client, params)
  file.update!(group_id: 2)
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

def dispatch(client, request, params)
  # The test driver sends this command directly over stdin. Browser requests
  # only supply method, path, body and the three forwarded HTTP headers.
  if request == { "command" => "revoke" }
    SingleFile.find(6).update!(data_provider_id: 2)
    deny_review(client, params)
    return { revoked: true }
  end
  path = request.fetch("path")
  headers = {
    "HTTP_ACCEPT" => request["accept"], "HTTP_X_REQUESTED_WITH" => request["xhr"], "HTTP_X_CSRF_TOKEN" => request["token"]
  }
  if request.fetch("method") == "GET" && REVIEW.include?(path)
    response = client.get(path, {}, headers)
    expect(response, 404) unless response.status == 200
    return { status: response.status, contentType: response.media_type, cache: response.headers["Cache-Control"],
             bytes: Base64.strict_encode64(response.body) }
  end
  response = case [request.fetch("method"), path]
    when ["GET", "/"], ["GET", display(1)], ["GET", display(2)], ["GET", display(3)], ["GET", display(6)]
      client.get(path, {}, headers)
    when ["POST", "/userfiles/quality_control"], ["POST", PANEL]
      client.post(path, request.fetch("body"), headers)
    else raise "Unexpected request"
  end
  { body: expect(response, 200) }
end

STDOUT.sync = true
folder = ARGV[1] && Pathname.new(ARGV[1]).realpath
Dir.mktmpdir("brainbrowser-qc-") do |tmp|
  ROOT = Pathname.new(tmp)
  views
  seed
  Dir.chdir(ROOT) do
    app = ActionDispatch::Session::CacheStore.new(ROUTES, cache: ActiveSupport::Cache::MemoryStore.new)
    client = Rack::Test::Session.new(ActionDispatch::Cookies.new(app), "portal.test")
    client.env("HTTPS", "on")
    params = verify(client, User.find_by!(login: "reader"))
    prepare_review(client, folder, params) if folder
    jquery = File.join(Gem.loaded_specs.fetch("jquery-rails").full_gem_path, "vendor/assets/javascripts")
    puts JSON.generate(jquery: jquery)
    STDIN.each_line do |line|
      puts JSON.generate(dispatch(client, JSON.parse(line), params))
    end
    # File 2 was displayed via group access. Recheck after revoking its provider.
    SingleFile.find(2).update!(data_provider_id: 2)
    denied(client, 2, params)
  end
end
