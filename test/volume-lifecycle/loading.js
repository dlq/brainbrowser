// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { loaders, fixture, mount } = volumeFixtures;

  QUnit.test("unregistered loader names cannot consume a volume slot", function(assert) {
    var viewer = mount();
    try {
      ["constructor", "toString", "__proto__"].forEach(function(type) {
        assert.throws(function() { viewer.loadVolume({ type: type }); }, /Unsupported Volume Type/);
      });
      viewer.loadVolume(fixture());
      assert.strictEqual(viewer.volumes.length, 1);
      assert.strictEqual(viewer.containers[0], viewer.dom_element.firstChild);
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("adjacent template controls stay in order and leave with their panels", function(assert) {
    var viewer = mount();
    var template = document.getElementById("qunit-fixture").appendChild(document.createElement("template"));
    template.id = "volume-controls";
    template.innerHTML = '<button>Before</button><div class="panels"></div><button>After</button>';
    try {
      var description = fixture();
      description.views = ["xspace", "zspace"];
      description.template = { element_id: template.id, viewer_insert_class: "panels" };
      viewer.loadVolume(description);
      var container = viewer.containers[0];
      assert.deepEqual(Array.from(container.children, node => node.tagName), ["BUTTON", "DIV", "BUTTON"]);
      assert.deepEqual(Array.from(container.querySelectorAll(".panels canvas"), node => node.getAttribute("aria-label")),
        ["xspace slice", "zspace slice"]);
      viewer.clearVolumes();
      assert.strictEqual(container.parentNode, null);
      assert.strictEqual(viewer.dom_element.childElementCount, 0);
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("an earlier reply inserts before the next live scan across a cancelled slot", function(assert) {
    var viewer = mount();
    var cancel = new AbortController();
    var reply;
    loaders.delayed = function(options, done) { reply = done; };
    try {
      viewer.loadVolume({ type: "delayed", views: ["zspace"] });
      viewer.loadVolume(Object.assign(fixture(), { signal: cancel.signal }));
      viewer.loadVolume(fixture());
      var middle = viewer.containers[1];
      var last = viewer.containers[2];
      cancel.abort();
      assert.strictEqual(middle.parentNode, null);
      loaders.minc(fixture(), reply);
      assert.strictEqual(viewer.containers[1], undefined);
      assert.strictEqual(viewer.containers[2], last, "the later scan keeps its ID");
      assert.strictEqual(viewer.dom_element.firstChild, viewer.containers[0]);
      assert.strictEqual(viewer.dom_element.lastChild, last);
    } finally {
      delete loaders.delayed;
      viewer.dispose();
    }
  });

  QUnit.test("replacement aborts a pending batch and ignores a non-cooperative loader", function(assert) {
    var done = assert.async();
    var viewer = mount();
    var pending = [];
    var completed = [];
    loaders.deferred = function(options, callback) {
      pending.push({ signal: options.signal, finish: function() { loaders.minc(fixture(), callback); } });
    };
    var description = { type: "deferred", views: ["zspace"] };
    try {
      viewer.loadVolumes({ volumes: [description], complete: function() { completed.push("old"); } });
      viewer.loadVolumes({ volumes: [description], complete: function() { completed.push("new"); } });
      viewer.loadVolume(description);
      pending[2].finish();
      var last = viewer.volumes[1];
      pending[1].finish();
      var first = viewer.volumes[0];
      pending[0].finish();
      assert.strictEqual(viewer.volumes[0], first, "late reply did not replace the first volume");
      assert.strictEqual(viewer.volumes[1], last, "append reserved a distinct slot");
      assert.strictEqual(viewer.dom_element.childNodes.length, 2, "no duplicate containers");
      assert.strictEqual(viewer.dom_element.firstChild, viewer.containers[0]);
      assert.strictEqual(description.signal, undefined, "input description is reusable");
      assert.ok(pending[0].signal.aborted, "transport was signalled");
      assert.ok(!pending[1].signal.aborted);
      viewer.loadVolume(description);
    } finally {
      delete loaders.deferred;
    }

    setTimeout(function() {
      assert.deepEqual(completed, ["new"]);
      viewer.dispose();
      assert.ok(pending[3].signal.aborted);
      pending[3].finish();
      assert.strictEqual(viewer.volumes.length, 0);
      done();
    }, 20);
  });

  QUnit.test("disposal inside a volume UI hook stops setup", function(assert) {
    var viewer = mount();
    var host = viewer.dom_element;
    viewer.addEventListener("volumeuiloaded", function() { viewer.dispose(); });
    viewer.loadVolume(fixture());
    assert.strictEqual(host.childNodes.length, 0);
    assert.strictEqual(viewer.volumes.length, 0);
    assert.ok(viewer.disposed);
  });

  QUnit.test("decode failure frees the slot before retry and closes both reply paths", function(assert) {
    var viewer = mount();
    var fail, reply, errors = [];
    loaders.delayed = function(options, done) { fail = options.onError; reply = done; };
    try {
      var description = { type: "delayed", onError: function(error) {
        errors.push(error.message);
        viewer.loadVolume(fixture());
      } };
      viewer.loadVolume(description);
      fail(new Error("read failed"));
      var replacement = viewer.volumes[0];
      assert.ok(replacement, "retry got slot zero");
      fail(new Error("duplicate"));
      loaders.minc(fixture(), reply);
      assert.strictEqual(viewer.volumes[0], replacement);
      viewer.loadVolume(description);
      viewer.clearVolumes();
      fail(new Error("superseded"));
      assert.deepEqual(errors, ["read failed"]);
      assert.strictEqual(viewer.volumes.length, 0);
    } finally {
      delete loaders.delayed;
      viewer.dispose();
    }
  });

  QUnit.test("invalid panel lists fail before reserving a slot", function(assert) {
    var viewer = mount();
    [[], ["xspace", "xspace"], ["missing"]].forEach(function(views) {
      assert.throws(function() { viewer.loadVolume({ type: "minc", views: views }); }, RangeError);
    });
    viewer.loadVolume(fixture());
    assert.strictEqual(viewer.volumes.length, 1);
    viewer.dispose();
  });

  QUnit.test("cancellation or replacement inside mapColors cannot publish an old panel", function(assert) {
    [false, true].forEach(function(replace) {
      var first = true, events = [];
      var controller = new AbortController();
      var viewer = mount(null, function() {
        if (!first) return;
        first = false;
        if (replace) viewer.loadVolumes({ volumes: [fixture()] });
        else controller.abort();
      });
      var host = viewer.dom_element;
      viewer.addEventListener("volumeuiloaded", function(e) { events.push(e.volume); });
      var description = fixture();
      description.signal = controller.signal;
      viewer.loadVolume(description);
      assert.strictEqual(events.length, replace ? 1 : 0, "only a current panel emits a UI event");
      assert.strictEqual(host.childNodes.length, events.length);
      if (replace) assert.strictEqual(events[0], viewer.volumes[0]);
      viewer.dispose();
      assert.strictEqual(host.childNodes.length, 0, "no orphan element");
    });
  });

  QUnit.test("a replacement started by an abort handler supersedes the interrupted batch", function(assert) {
    var viewer = mount();
    loaders.interrupted = function(options) {
      options.signal.addEventListener("abort", function() {
        viewer.loadVolumes({ volumes: [fixture()] });
      });
    };
    try {
      viewer.loadVolume({ type: "interrupted" });
      viewer.loadVolumes({ volumes: [fixture(), fixture()] });
      assert.strictEqual(viewer.volumes.length, 1, "only the newest batch was installed");
      assert.strictEqual(viewer.dom_element.childNodes.length, 1);
    } finally {
      delete loaders.interrupted;
      viewer.dispose();
    }
  });

  QUnit.test("late and duplicate loader replies cannot overwrite a reserved slot", function(assert) {
    var viewer = mount();
    var late;
    loaders.failing = function(options, reply) {
      late = reply;
      throw new Error("decode failed");
    };
    try {
      assert.throws(function() { viewer.loadVolume({ type: "failing" }); }, /decode failed/);
      viewer.loadVolume(fixture());
      var valid = viewer.volumes[0];
      loaders.minc(fixture(), late);
      assert.strictEqual(viewer.volumes[0], valid, "a retry owns its slot");
      viewer.clearVolumes();
      var reply;
      loaders.failing = function(options, done) { reply = done; };
      viewer.loadVolume({ type: "failing", views: ["zspace"] });
      loaders.minc(fixture(), reply);
      var first = viewer.volumes[0];
      loaders.minc(fixture(), reply);
      assert.strictEqual(viewer.volumes[0], first, "only the first reply was accepted");
      assert.strictEqual(viewer.dom_element.childNodes.length, 1, "no orphan containers");
    } finally {
      delete loaders.failing;
      viewer.dispose();
    }
  });

  QUnit.test("batch and caller cancellation both reach readers without AbortSignal.any", function(assert) {
    var viewer = mount();
    var caller = new AbortController();
    var any = AbortSignal.any;
    var signal;
    loaders.waiting = function(options) { signal = options.signal; };
    try {
      AbortSignal.any = undefined;
      var description = { type: "waiting", signal: caller.signal };
      viewer.loadVolume(description);
      viewer.clearVolumes();
      assert.ok(signal.aborted, "batch replacement stopped the reader");
      assert.notOk(caller.signal.aborted, "host still owns its signal");
      viewer.loadVolume(description);
      assert.notOk(signal.aborted);
      caller.abort();
      assert.ok(signal.aborted, "caller stopped the reader");
    } finally {
      AbortSignal.any = any;
      delete loaders.waiting;
      viewer.dispose();
    }
  });

  QUnit.test("abort during initial panel setup releases the slot before a retry", function(assert) {
    var viewer = mount();
    var controller = new AbortController();
    var description = fixture();
    description.signal = controller.signal;
    var stop = viewer.addEventListener("volumeuiloaded", function() {
      controller.abort();
    });
    viewer.loadVolume(description);
    stop();
    assert.strictEqual(viewer.volumes.length, 0);
    assert.strictEqual(viewer.dom_element.childNodes.length, 0);
    viewer.loadVolume(fixture());
    assert.strictEqual(viewer.volumes.length, 1);
    assert.strictEqual(viewer.dom_element.childNodes.length, 1);
    viewer.dispose();
  });

  QUnit.test("a delayed template failure releases its panel and reservation", function(assert) {
    var viewer = mount();
    var reply, panel;
    var template = document.getElementById("qunit-fixture").appendChild(document.createElement("template"));
    template.id = "failing-template";
    template.innerHTML = '<div class="panels"></div>';
    loaders.delayed = function(options, done) { reply = done; };
    try {
      viewer.loadVolume({
        type: "delayed", views: ["zspace"],
        template: {
          element_id: template.id, viewer_insert_class: "panels",
          complete: function(volume) {
            panel = volume.display.getPanel("zspace");
            throw new Error("template interrupted");
          }
        }
      });
      assert.throws(function() { loaders.minc(fixture(), reply); }, /template interrupted/);
      assert.strictEqual(panel.directPropagationTargets().length, 0);
      assert.strictEqual(viewer.volumes.length, 0);
      viewer.loadVolume(fixture());
      assert.strictEqual(viewer.volumes.length, 1);
      assert.strictEqual(viewer.containers[0], viewer.dom_element.firstChild, "retry uses the first slot");
    } finally {
      delete loaders.delayed;
      viewer.dispose();
    }
  });
})();
