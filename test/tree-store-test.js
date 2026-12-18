/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2011
* The Royal Institution for the Advancement of Learning
* McGill University
*
* This program is free software: you can redistribute it and/or modify
* it under the terms of the GNU Affero General Public License as
* published by the Free Software Foundation, either version 3 of the
* License, or (at your option) any later version.
*
* This program is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU Affero General Public License for more details.
*
* You should have received a copy of the GNU Affero General Public License
* along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/

/*
* Author: Tarek Sherif <tsherif@gmail.com> (http://tareksherif.ca/)
*/

QUnit.test("tree_store.set()", function(assert) {
  var ts = BrainBrowser.createTreeStore();

  ts.set(1, 2, 3, "item");
  assert.strictEqual(ts.get(1, 2, 3), "item");
});

QUnit.test("tree_store.remove()", function(assert) {
  var ts = BrainBrowser.createTreeStore();

  ts.set(1, 2, 3, "item");
  assert.strictEqual(ts.remove(), null, "an empty path does not clear the store");
  assert.strictEqual(ts.remove(1, 2, 3), "item");
  assert.strictEqual(ts.get(1, 2, 3), null);
  assert.strictEqual(ts.remove(1, 2, 3), null);
  assert.strictEqual(ts.remove("missing", 2), null);
  assert.deepEqual(Object.keys(ts.get(1, 2)), []);
  ts.forEach(3, function() { assert.ok(false, "removed item visited"); });
});

QUnit.test("Iteration skips siblings removed by an earlier callback", function(assert) {
  var ts = BrainBrowser.createTreeStore();
  ts.reset({ first: 1, second: 2, pending: undefined });
  assert.strictEqual(ts.get("pending"), null);
  assert.strictEqual(ts.remove("pending"), null);
  var visited = [];
  ts.forEach(1, function(value) {
    visited.push(value);
    ts.remove("second");
  });
  assert.deepEqual(visited, [1]);
});

QUnit.test("Nested configuration cannot replace a scalar with a namespace", function(assert) {
  var config = BrainBrowser.config;
  var errors = [];
  var off = BrainBrowser.events.addEventListener("error", function(event) { errors.push(event.message); });
  try {
    [false, 0, "", null, "gray"].forEach(function(value) {
      config.set("viewer.mode", value);
      assert.throws(function() { config.set("viewer.mode.key", 1); }, /non-object/);
      assert.strictEqual(config.get("viewer.mode"), value);
      assert.strictEqual(config.get("viewer.mode.key"), null);
    });
    assert.strictEqual(errors.length, 5);
    assert.ok(errors[0].includes("[viewer][mode][key]"));
    config.set("viewer.mode", {});
    config.set("viewer.mode.key", 1);
    assert.strictEqual(config.get("viewer.mode.key"), 1, "explicit replacement permits a retry");
  } finally {
    off();
  }
});

QUnit.test("Tree operations only visit the store's own nodes", function(assert) {
  var ts = BrainBrowser.createTreeStore();
  var inherited = { settings: { colour: "gray" } };
  var visited = [];
  ts.reset(Object.create(inherited));
  assert.strictEqual(ts.get("settings", "colour"), null);
  assert.strictEqual(ts.remove("settings", "colour"), null);
  ts.set("settings", "colour", "hot");
  assert.strictEqual(inherited.settings.colour, "gray");
  assert.strictEqual(ts.get("constructor"), null);
  ts.set("constructor", "name", "scan");
  ts.set("name", "scan");
  ts.set("empty", null);
  assert.strictEqual(ts.get("name", "length"), null);
  assert.strictEqual(ts.remove("empty", "item"), null);
  ts.forEach(2, function(value) { visited.push(value); });
  assert.deepEqual(visited, ["hot", "scan"]);
});

QUnit.test("tree_store.reset() with no arguments", function(assert) {
  var ts = BrainBrowser.createTreeStore();

  ts.set(1, 2, 3, "item");
  assert.strictEqual(ts.get(1, 2, 3), "item");
  ts.reset();
  assert.deepEqual(ts.get(), {});
});

QUnit.test("tree_store.reset() with arguments", function(assert) {
  var ts = BrainBrowser.createTreeStore();
  var tree = {x: {y: "z"}};
  ts.reset(tree);
  assert.deepEqual(ts.get(), tree);
});

QUnit.test("tree_store.forEach()", function(assert) {
  var ts = BrainBrowser.createTreeStore();
  var result = [];
  var items = ["item1", "item2", "item3", "item4"]

  ts.set(1, 2, 3, items[0]);
  ts.set(1, 2, 4, items[1]);
  ts.set(1, 3, 4, items[2]);
  ts.set("a", "b", "c", items[3]);
  ts.forEach(3, function(item) {
    result.push(item);
  });

  assert.deepEqual(result, items);
});
