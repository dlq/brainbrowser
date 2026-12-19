// SPDX-License-Identifier: AGPL-3.0-or-later
(function() {
  "use strict";

  const { VolumeViewer, fixture, mount, press, pressRight, scan, temporalScan } = volumeFixtures;

  QUnit.test("a pinch survives focus moving to another panel and ends on cancel or blur", function(assert) {
    var viewer = mount();
    function touch(panel, type, xs, touchesOnly) {
      var box = panel.canvas.getBoundingClientRect();
      var event = new Event(type, { bubbles: true, cancelable: true });
      event.touches = xs.map(function(x) {
        return { clientX: box.left + x, clientY: box.top + 10 };
      });
      if (!touchesOnly) event.targetTouches = event.touches;
      panel.canvas.dispatchEvent(event);
      return event.defaultPrevented;
    }
    try {
      viewer.loadVolume(fixture());
      viewer.loadVolume(fixture());
      var first = viewer.volumes[0].display.getPanel("zspace");
      var second = viewer.volumes[1].display.getPanel("zspace");
      var zoom = first.zoom;
      touch(first, "touchstart", [5, 15]);
      touch(second, "touchstart", [12]);
      assert.strictEqual(viewer.active_panel, second, "keyboard focus follows the latest contact");
      assert.ok(touch(first, "touchmove", [5, 20]));
      assert.strictEqual(first.zoom, zoom * 1.05, "the first pinch keeps its baseline");
      touch(second, "touchcancel", []);
      assert.notOk(touch(second, "touchmove", [13]), "cancellation releases the second drag");
      assert.ok(touch(first, "touchmove", [5, 25]), "cancellation only affects its own panel");
      window.dispatchEvent(new Event("blur"));
      assert.notOk(touch(first, "touchmove", [5, 30]), "window blur ends even an unfocused pinch");
      touch(first, "touchstart", [5, 15]);
      first.canvas.blur();
      assert.notOk(touch(first, "touchmove", [5, 20]), "leaving the panels ends the pinch");
      first.canvas.addEventListener("focus", function() { second.canvas.focus(); }, { once: true });
      touch(first, "touchstart", [5]);
      assert.strictEqual(viewer.active_panel, second);
      assert.notOk(touch(first, "touchmove", [8]), "a host redirecting focus prevents a new drag");
      touch(first, "touchend", []);
      var x = first.image_center.x;
      touch(first, "touchstart", [5, 10, 15], true);
      assert.ok(touch(first, "touchmove", [8, 13, 18], true));
      assert.strictEqual(first.image_center.x, x + 3, "three fingers pan even without targetTouches");
      touch(first, "touchend", [], true);
      touch(first, "touchstart", [5, 15]);
      viewer.dispose();
      assert.notOk(touch(first, "touchmove", [5, 20]), "detached panels release the gesture");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("a host redirecting focus during a mouse press keeps the drag and shortcuts inactive", function(assert) {
    var viewer = mount();
    try {
      viewer.loadVolume(fixture());
      var panel = viewer.volumes[0].display.getPanel("zspace");
      var canvas = panel.canvas;
      var input = viewer.dom_element.appendChild(document.createElement("input"));
      var point = panel.volume.getWorldCoords();
      var box = canvas.getBoundingClientRect();
      canvas.addEventListener("focus", function() { input.focus(); }, { once: true });
      canvas.dispatchEvent(new MouseEvent("mousedown", {
        bubbles: true, cancelable: true, ctrlKey: true, clientX: box.left + 4, clientY: box.top + 4
      }));
      assert.strictEqual(document.activeElement, input);
      assert.strictEqual(viewer.active_panel, null);
      assert.notOk(panel.mouse.left, "the rejected press releases the tracked button without a mouseup");
      assert.ok(canvas.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, cancelable: true })),
        "no document drag handler consumes the next move");
      assert.notOk(pressRight(canvas), "the canvas does not own shortcuts");
      assert.deepEqual(panel.volume.getWorldCoords(), point, "the rejected press leaves the voxel alone");
      canvas.focus();
      press(canvas, 17);
      assert.strictEqual(panel.anchor, null, "refocusing cannot revive the rejected measurement");
      assert.ok(pressRight(canvas), "a fresh focus restores keyboard navigation");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("an interrupted mouse drag cannot move linked voxels or restart a measurement", function(assert) {
    var viewer = mount();
    try {
      viewer.setDefaultPanelSize(80, 48);
      viewer.loadVolume(scan(false));
      viewer.loadVolume(scan(true));
      viewer.synced = true;
      var panel = viewer.volumes[0].display.getPanel("zspace");
      var canvas = panel.canvas;
      function mouse(type, x) {
        var box = canvas.getBoundingClientRect();
        return !canvas.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, clientX: Math.ceil(box.left + x), clientY: Math.ceil(box.top + 24)
        }));
      }
      ["blur", "visibilitychange", "mouseup"].forEach(function(type) {
        mouse("mousedown", 24);
        press(canvas, 17);
        assert.ok(panel.anchor, "Ctrl starts measuring during the active drag");
        (type === "blur" ? window : document).dispatchEvent(new Event(type));
        assert.notOk(mouse("mousemove", 72), type + " ends the drag");
        assert.ok(pressRight(canvas), "the focused panel still handles keys");
        viewer.volumes.forEach(function(volume) {
          assert.deepEqual(volume.getWorldCoords(), { x: 14, y: 21, z: 32 }, "only the arrow moves the cursor");
        });
        press(canvas, 17);
        assert.strictEqual(panel.anchor, null, "Ctrl alone cannot measure after " + type);
      });
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("replacing a focused panel revokes shortcuts on the retired canvas", async function(assert) {
    var viewer = mount();
    try {
      await new Promise(function(resolve) {
        viewer.loadVolumes({ volumes: [temporalScan(10), temporalScan(100)], complete: resolve });
      });
      viewer.synced = true;
      var volume = viewer.volumes[0];
      var old = volume.display.getPanel("zspace");
      var peer = viewer.volumes[1].display.getPanel("zspace");
      old.canvas.focus();
      volume.display.setPanel("zspace", VolumeViewer.createPanel({
        volume: volume, axis: "zspace", canvas: document.createElement("canvas")
      }));
      assert.strictEqual(viewer.active_panel, null, "the host may retire a panel before removing its canvas");
      assert.notOk(press(old.canvas, 32), "Space on a retired canvas belongs to the host");
      assert.strictEqual(peer.volume.current_time, 0, "the linked image did not advance");
      peer.canvas.focus();
      assert.ok(press(peer.canvas, 32));
      assert.strictEqual(volume.current_time, 1, "a live panel still advances both images");
    } finally {
      viewer.dispose();
    }
  });

  QUnit.test("only a focused canvas owns shortcuts, including after remount", function(assert) {
    var a = mount();
    var b = mount();
    var host = a.dom_element;
    var input = host.appendChild(document.createElement("input"));
    a.loadVolume(fixture());
    b.loadVolume(fixture());
    var first = host.querySelector("canvas");
    var second = b.dom_element.querySelector("canvas");
    first.focus();
    assert.ok(pressRight(first));
    assert.strictEqual(a.volumes[0].position.xspace, 3);
    assert.strictEqual(b.volumes[0].position.xspace, 2);
    second.focus();
    assert.ok(pressRight(second));
    assert.strictEqual(b.volumes[0].position.xspace, 3);
    input.focus();
    assert.ok(!pressRight(input), "leave the host input alone");
    assert.ok(!pressRight(second), "an unfocused canvas has no keyboard ownership");
    a.dispose();
    a.dispose();
    assert.strictEqual(host.childNodes.length, 1, "removed only viewer containers");
    assert.strictEqual(host.firstChild, input);
    assert.strictEqual(a.dom_element, null);
    a.loadVolume(fixture());
    assert.strictEqual(a.volumes.length, 0);
    var replacement = mount(host);
    replacement.loadVolume(fixture());
    var third = host.querySelector("canvas");
    third.focus();
    assert.ok(pressRight(third));
    assert.strictEqual(replacement.volumes[0].position.xspace, 3);
    replacement.dispose();
    b.dispose();
  });
})();
