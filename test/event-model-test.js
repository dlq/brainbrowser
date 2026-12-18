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

function testException(assert, test, prevent_logging) {
  var console_log, console_error;
  
  if (prevent_logging) {
    console_log = console.log;
    console_error = console.error;
    console.log = function() {};
    console.error = function() {};
  }

  try {
    test();
    assert.ok(true);
  } catch (exception) {
    assert.ok(false);
  }

  if (prevent_logging) {
    console.log = console_log;
    console.error = console_error;
  }
}

QUnit.test("Listen for and trigger an event.", function(assert) {
  var o = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function() { triggered = true; });

  o.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Set 'this' to triggering object", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function() { 
    assert.strictEqual(this, o);
  });

  o.triggerEvent("event");
});

QUnit.test("Pass event object to an handler", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function(event) { 
    assert.notStrictEqual(event, undefined);
  });

  o.triggerEvent("event");
});

QUnit.test("Default event object should have 'target' and 'name' set", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, o);
  });

  o.triggerEvent("event");
});

QUnit.test("Pass event object", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function(event) { 
    assert.strictEqual(event.test, "test");
  });

  o.triggerEvent("event", {test: "test"});
});

QUnit.test("Passed event object should have 'target' and 'name' set", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, o);
    assert.strictEqual(event.test, "test");
  });

  o.triggerEvent("event", {test: "test"});
});

QUnit.test("Don't allow override of event object 'target' and 'name'", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, o);
  });

  o.triggerEvent("event", {name: "wrong", target: "wrong"});
});

QUnit.test("Event handlers should not throw exceptions", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("event", function() { 
    throw "Error";
  });

  testException(assert, function() {
    o.triggerEvent("event");
  }, true);
});

QUnit.test("Use '*' listen for any event", function(assert) {
  var o = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("*", function() { triggered = true; });

  o.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Pass default event object to '*' listener", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("*", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, o);
  });

  o.triggerEvent("event");
});

QUnit.test("Pass event object to '*' listener", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("*", function(event) { 
    assert.strictEqual(event.test, "test");
  });

  o.triggerEvent("event", {test: "test"});
});

QUnit.test("Passed event object should have 'target' and 'name' set in '*' listener", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("*", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, o);
    assert.strictEqual(event.test, "test");
  });

  o.triggerEvent("event", {test: "test"});
});

QUnit.test("Don't allow override of event object 'target' and 'name' in '*' listener", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("*", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, o);
  });

  o.triggerEvent("event", {name: "wrong", target: "wrong"});
});

QUnit.test("Set 'this' to triggering object when listening for '*'", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("*", function() { 
    assert.strictEqual(this, o);
  });

  o.triggerEvent("event");
});

QUnit.test("'*'' handlers should not throw exceptions", function(assert) {
  var o = {};

  BrainBrowser.events.addEventModel(o);

  o.addEventListener("*", function() { 
    throw "Error";
  });

  testException(assert, function() {
    o.triggerEvent("event");
  }, true);
});

QUnit.test("Propagate events", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Propagate events uniquely", function(assert) {
  var source = {};
  var target = {};
  var count = 0;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  source.propagateEventTo("event", target);
  target.addEventListener("event", function() { count++; });

  source.triggerEvent("event");

  assert.strictEqual(count, 1);
});

QUnit.test("Propagate event object", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("event", function(event) { 
    assert.deepEqual(event, event_object);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Propagated event object should have source as target", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("event", function(event) { 
    assert.strictEqual(event.target, source);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Propagate events to '*' listener", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("*", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Set 'this' to source object when propagating events", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("event", function() { 
    assert.strictEqual(this, source);
  });

  source.triggerEvent("event");
});

QUnit.test("Set 'this' to source object when propagating events to '*' listener", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("*", function() { 
    assert.strictEqual(this, source);
  });

  source.triggerEvent("event");
});

QUnit.test("Propagate event from an object", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("event", source);
  target.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Receive event object when propagating event from an object", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("event", source);
  target.addEventListener("event", function(event) { 
    assert.deepEqual(event, event_object);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Set event object target to source when propagating event from an object", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("event", source);
  target.addEventListener("event", function(event) { 
    assert.strictEqual(event.target, source);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Set 'this' to source object when propagating event from an object", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("event", source);
  target.addEventListener("event", function() { 
    assert.strictEqual(this, source);
  });

  source.triggerEvent("event");
});

QUnit.test("Propagate any event from an object with the '*' listener", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("event", source);
  target.addEventListener("*", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Set 'this' to source object when propagating events from an object to a '*' listener", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("event", source);
  target.addEventListener("*", function() { 
    assert.strictEqual(this, source);
  });

  source.triggerEvent("event");
});

QUnit.test("Propagate all events using '*'", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("*", target);
  target.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Propagate events uniquely when using '*'", function(assert) {
  var source = {};
  var target = {};
  var count = 0;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  source.propagateEventTo("*", target);
  target.addEventListener("event", function() { count++; });

  source.triggerEvent("event");

  assert.strictEqual(count, 1);
});

QUnit.test("Set 'this' to source object when propagating all events using '*'", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("*", target);
  target.addEventListener("event", function() { 
      assert.strictEqual(this, source);
    });

  source.triggerEvent("event");
});

QUnit.test("Send event object when propagating all events using '*'", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("*", target);
  target.addEventListener("event", function(event) { 
    assert.deepEqual(event, event_object);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Set source event object target and name when propagating all events using '*'", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("*", target);
  target.addEventListener("event", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, source);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Propagate all events from an object using '*'", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("*", source);
  target.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Set 'this' to source object when propagating all events from an object using '*'", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("*", source);
  target.addEventListener("event", function() { 
      assert.strictEqual(this, source);
    });

  source.triggerEvent("event");
});

QUnit.test("Send event object when propagating all events from an object using '*'", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("*", source);
  target.addEventListener("event", function(event) { 
    assert.deepEqual(event, event_object);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Set source event object target and name when propagating all events from an object using '*'", function(assert) {
  var source = {};
  var target = {};
  var event_object = {prop: "prop"};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  target.propagateEventFrom("*", source);
  target.addEventListener("event", function(event) { 
    assert.strictEqual(event.name, "event");
    assert.strictEqual(event.target, source);
  });

  source.triggerEvent("event", event_object);
});

QUnit.test("Propagate events to BrainBrowser.events", function(assert) {
  var source = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);
});

QUnit.test("Propagate events to BrainBrowser.events only once in a chain", function(assert) {
  var source = {};
  var target = {};
  var count = 0;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  BrainBrowser.events.addEventListener("event", function() { count++; });

  source.triggerEvent("event");

  assert.strictEqual(count, 1);
});

QUnit.test("Adding a relay during dispatch preserves global delivery for the current event", function(assert) {
  var panel = {}, display = {}, viewer = {}, frames = [];
  [panel, display, viewer].forEach(BrainBrowser.events.addEventModel);
  panel.propagateEventTo("draw", display);
  panel.addEventListener("draw", function() { display.propagateEventTo("*", viewer); });
  viewer.addEventListener("draw", function(event) { frames.push("viewer " + event.frame); });
  var off = BrainBrowser.events.addEventListener("draw", function(event) {
    frames.push("global " + event.frame);
  });
  try {
    panel.triggerEvent("draw", { frame: 1 });
    panel.triggerEvent("draw", { frame: 2 });
    assert.deepEqual(frames, ["global 1", "viewer 2", "global 2"]);
  } finally {
    off();
  }
});

QUnit.test("List direct propagation targets", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);

  assert.deepEqual(source.directPropagationTargets("event"), [target]);
});

QUnit.test("directPropagationTargets() should list multiple propagation targets", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  source.propagateEventTo("event", target2);

  assert.deepEqual(source.directPropagationTargets("event"), [target1, target2]);
});

QUnit.test("directPropagationTargets() should not list recursive targets", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  target1.propagateEventTo("event", target2);

  assert.deepEqual(source.directPropagationTargets("event"), [target1]);
});

QUnit.test("directPropagationTargets() should list propagation targets uniquely", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  source.propagateEventTo("event", target2);
  target1.propagateEventTo("event", target2);

  assert.deepEqual(source.directPropagationTargets("event"), [target1, target2]);
});

QUnit.test("directPropagationTargets() should list '*' propagation", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("*", target);

  assert.deepEqual(source.directPropagationTargets("event"), [target]);
});

QUnit.test("directPropagationTargets() should list '*' propagation uniquely", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  source.propagateEventTo("*", target);

  assert.deepEqual(source.directPropagationTargets("event"), [target]);
});

QUnit.test("directPropagationTargets() should default to listing all direct targets", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  source.propagateEventTo("event", target2);

  assert.deepEqual(source.directPropagationTargets(), [target1, target2]);
});

QUnit.test("List all propagation targets", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);

  assert.deepEqual(source.allPropagationTargets("event"), [target]);
});

QUnit.test("allPropagationTargets() should list multiple propagation targets", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  source.propagateEventTo("event", target2);

  assert.deepEqual(source.allPropagationTargets("event"), [target1, target2]);
});

QUnit.test("allPropagationTargets() should list propagation targets recursively", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  target1.propagateEventTo("event", target2);

  assert.deepEqual(source.allPropagationTargets("event"), [target1, target2]);
});

QUnit.test("allPropagationTargets() should list propagation targets uniquely", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  source.propagateEventTo("event", target2);
  target1.propagateEventTo("event", target2);

  assert.deepEqual(source.allPropagationTargets("event"), [target1, target2]);
});

QUnit.test("allPropagationTargets() should list '*' propagation", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("*", target);

  assert.deepEqual(source.allPropagationTargets("event"), [target]);
});

QUnit.test("allPropagationTargets() should list '*' propagation uniquely", function(assert) {
  var source = {};
  var target = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  source.propagateEventTo("*", target);

  assert.deepEqual(source.allPropagationTargets("event"), [target]);
});

QUnit.test("allPropagationTargets() should default to listing all targets", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  target1.propagateEventTo("event", target2);

  assert.deepEqual(source.allPropagationTargets(), [target1, target2]);
});

QUnit.test("Throw an exception on attempts to propagate to an object without an event model", function(assert) {
  var source = {};

  BrainBrowser.events.addEventModel(source);

  assert.throws(function() {
      source.propagateEventTo("event", {});
    },
    /event model/
  );
});

QUnit.test("Throw an exception on attempts to propagate from BrainBrowser.events", function(assert) {
  var target = {};

  BrainBrowser.events.addEventModel(target);

  assert.throws(function() {
      BrainBrowser.events.propagateEventTo("event", target);
    },
    /cycle/
  );
});

QUnit.test("Throw an exception on cycles", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  target1.propagateEventTo("event", target2);

  assert.throws(function() {
      target2.propagateEventTo("event", source);
    },
    /cycle/
  );
});

QUnit.test("Stop propagating events", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);

  triggered = false;

  source.stopPropagatingTo(target);
  source.triggerEvent("event");

  assert.strictEqual(triggered, false);
});

QUnit.test("Stop propagating events should only stop propagating to given object", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};
  var triggered1 = false;
  var triggered2 = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  source.propagateEventTo("event", target2);
  target1.addEventListener("event", function() { triggered1 = true; });
  target2.addEventListener("event", function() { triggered2 = true; });

  source.triggerEvent("event");

  assert.ok(triggered1);
  assert.ok(triggered2);

  triggered1 = false;
  triggered2 = false;

  source.stopPropagatingTo(target1);
  source.triggerEvent("event");

  assert.strictEqual(triggered1, false);
  assert.ok(triggered2);
});

QUnit.test("Stop propagating '*'", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("*", target);
  target.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);

  triggered = false;

  source.stopPropagatingTo(target);
  source.triggerEvent("event");

  assert.strictEqual(triggered, false);
});

QUnit.test("Triggering 'eventmodelcleanup' event should stop propagation", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("event", target);
  target.addEventListener("event", function() { triggered = true; });

  source.triggerEvent("event");

  assert.ok(triggered);

  triggered = false;

  target.triggerEvent("eventmodelcleanup");
  source.triggerEvent("event");

  assert.strictEqual(triggered, false);
});

QUnit.test("Triggering 'eventmodelcleanup' event should not interfere with other propagation in a chain", function(assert) {
  var source = {};
  var target1 = {};
  var target2 = {};
  var triggered1 = false;
  var triggered2 = false;

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target1);
  BrainBrowser.events.addEventModel(target2);

  source.propagateEventTo("event", target1);
  target1.propagateEventTo("event", target2);
 
  target1.addEventListener("event", function() { triggered1 = true; });
  target2.addEventListener("event", function() { triggered2 = true; });

  source.triggerEvent("event");

  assert.ok(triggered1);
  assert.ok(triggered2);

  triggered1 = false;
  triggered2 = false;

  target1.triggerEvent("eventmodelcleanup");

  source.triggerEvent("event");
  assert.strictEqual(triggered1, false);
  assert.strictEqual(triggered2, false);

  target1.triggerEvent("event");
  assert.ok(triggered1);
  assert.ok(triggered2);
});

QUnit.test("Should not propagate unpropagated events", function(assert) {
  var source = {};
  var target = {};
  var triggered = false;

  BrainBrowser.events.unpropagatedEvent("unpropagated");

  BrainBrowser.events.addEventModel(source);
  BrainBrowser.events.addEventModel(target);

  source.propagateEventTo("unpropagated", target);
  target.addEventListener("unpropagated", function() { triggered = true; });

  source.triggerEvent("unpropagated");

  assert.strictEqual(triggered, false);
});

QUnit.test("Unsubscribing is independent and safe during dispatch", function(assert) {
  var owner = {};
  var result = [];
  BrainBrowser.events.addEventModel(owner);
  function twice() { result.push("same"); }
  var first = owner.addEventListener("constructor", twice);
  owner.addEventListener("constructor", function() { last(); });
  var last = owner.addEventListener("constructor", twice);
  owner.addEventListener("constructor", function() { result.push("next"); });
  owner.triggerEvent("constructor");
  first();
  first();
  owner.triggerEvent("constructor");
  assert.deepEqual(result, ["same", "next", "next"]);
});

QUnit.test("A timer-backed frame can be cancelled and replaced before the next draw", function(assert) {
  var done = assert.async();
  var frame = window.requestAnimationFrame(function() { assert.step("cancelled draw"); });
  window.cancelAnimationFrame(frame);
  window.requestAnimationFrame(function(timestamp) {
    assert.ok(Number.isFinite(timestamp), "draws receive a timestamp for surface rotation");
    assert.step("draw");
    assert.verifySteps(["scheduled", "draw"]);
    done();
  });
  assert.step("scheduled");
});

QUnit.test("Permanent disposal releases local and incoming and outgoing subscriptions", function(assert) {
  var source = {}, middle = {}, target = {};
  [source, middle, target].forEach(BrainBrowser.events.addEventModel);
  source.propagateEventTo("*", middle);
  middle.propagateEventTo("*", target);
  var calls = 0;
  middle.addEventListener("ping", function() { calls++; });
  target.addEventListener("ping", function() { calls++; });
  middle.addEventListener("eventmodelcleanup", function() {
    calls++;
    middle.disposeEventModel();
  });
  source.triggerEvent("ping");
  middle.disposeEventModel();
  middle.disposeEventModel();
  var unsubscribe = middle.addEventListener("ping", function() { calls++; });
  source.propagateEventTo("*", middle);
  source.triggerEvent("ping");
  middle.triggerEvent("ping");
  unsubscribe();
  unsubscribe();
  assert.strictEqual(calls, 3);
  assert.deepEqual(source.directPropagationTargets(), []);
  assert.deepEqual(middle.directPropagationTargets(), []);
});

QUnit.test("A wildcard cannot complete a cycle through a named event", function(assert) {
  var source = {}, relay = {}, target = {};
  [source, relay, target].forEach(BrainBrowser.events.addEventModel);
  source.propagateEventTo("*", relay);
  relay.propagateEventTo("slice", target);
  assert.throws(function() { target.propagateEventTo("*", source); }, /cycle/);
});

QUnit.test("Traversal terminates for loops that carry different events", function(assert) {
  var source = {}, relay = {}, target = {};
  [source, relay, target].forEach(BrainBrowser.events.addEventModel);
  source.propagateEventTo("slice", relay);
  relay.propagateEventTo("time", target);
  target.propagateEventTo("*", source);
  assert.deepEqual(source.allPropagationTargets(), [relay, target]);
  assert.deepEqual(source.allPropagationTargets("slice"), [relay]);
});

QUnit.test("Removing a propagation target during dispatch stops pending delivery", function(assert) {
  var source = {}, target = {};
  [source, target].forEach(BrainBrowser.events.addEventModel);
  source.propagateEventTo("slice", target);
  var calls = 0;
  source.addEventListener("slice", function() { source.stopPropagatingTo(target); });
  target.addEventListener("slice", function() { calls++; });
  source.triggerEvent("slice");
  assert.strictEqual(calls, 0);
});

QUnit.test("remounting the same target during a draw cannot deliver the old draw", function(assert) {
  var source = {}, target = {}, frames = [];
  [source, target].forEach(BrainBrowser.events.addEventModel);
  source.propagateEventTo("*", target);
  var off = source.addEventListener("draw", function() {
    off();
    target.triggerEvent("eventmodelcleanup");
    source.propagateEventTo("*", target);
    target.addEventListener("draw", function(event) { frames.push(event.frame); });
    source.addEventListener("*", function(event) { frames.push("all " + event.frame); });
  });
  source.triggerEvent("draw", { frame: 1 });
  source.triggerEvent("draw", { frame: 2 });
  assert.deepEqual(frames, ["all 2", 2], "new subscriptions start with the next draw");
});

QUnit.test("A mixed relay cannot forward a draw to a newly attached viewer or listener", function(assert) {
  var panel = {}, display = {}, viewer = {};
  var frames = [];
  [panel, display, viewer].forEach(BrainBrowser.events.addEventModel);
  panel.propagateEventTo("*", display);
  display.propagateEventTo("draw", viewer);
  viewer.addEventListener("draw", function(event) { frames.push("viewer " + event.frame); });
  var off = panel.addEventListener("draw", function() {
    off();
    viewer.triggerEvent("eventmodelcleanup");
    display.propagateEventTo("*", viewer);
    display.addEventListener("draw", function(event) { frames.push("display " + event.frame); });
    panel.triggerEvent("draw", { frame: 2 });
  });
  panel.triggerEvent("draw", { frame: 1 });
  panel.triggerEvent("draw", { frame: 3 });
  assert.deepEqual(frames, ["display 2", "viewer 2", "display 3", "viewer 3"]);
});

QUnit.test("Disposing a panel during a relay cancels the rest of that draw", function(assert) {
  var panel = {}, display = {}, viewer = {};
  var calls = [];
  [panel, display, viewer].forEach(BrainBrowser.events.addEventModel);
  panel.propagateEventTo("draw", display);
  display.propagateEventTo("*", viewer);
  display.addEventListener("draw", function() { panel.disposeEventModel(); });
  display.addEventListener("*", function(event) { calls.push(event.frame); });
  viewer.addEventListener("draw", function(event) { calls.push(event.frame); });
  panel.triggerEvent("draw", { frame: 1 });
  display.triggerEvent("draw", { frame: 2 });
  assert.deepEqual(calls, [2, 2]);
});

QUnit.test("A listener throwing a null value cannot break cleanup", function(assert) {
  var source = {}, target = {};
  [source, target].forEach(BrainBrowser.events.addEventModel);
  target.addEventListener("eventmodelcleanup", function() { throw null; });
  source.propagateEventTo("*", target);
  testException(assert, function() { target.disposeEventModel(); }, true);
  assert.deepEqual(source.directPropagationTargets(), []);
});

QUnit.test("Numeric inputs are finite scalars and extrema respect array boundaries", function(assert) {
  var utils = BrainBrowser.utils;
  assert.ok(utils.isNumeric(" -2.5e-3 "));
  assert.ok(utils.isNumeric(0));
  ["", "1mm", "1e", Infinity, NaN, [1, 2], new Uint8Array([1]), null].forEach(function(value) {
    assert.notOk(utils.isNumeric(value));
  });
  var samples = new Float32Array([-10, 4, -2, 5, 20]).subarray(1, 4);
  assert.strictEqual(utils.min(samples), -2);
  assert.strictEqual(utils.max(samples), 5);
  assert.strictEqual(utils.min(6, -2, 1), -2);
  assert.strictEqual(utils.max([]), undefined);
  assert.strictEqual(utils.min("31"), "31");
  assert.ok(Number.isNaN(utils.max([3, NaN, 2])));
});

QUnit.test("one zoom step per wheel gesture leaves horizontal scrolling to the host", function(assert) {
  var owner = {};
  BrainBrowser.events.addEventModel(owner);
  var modern = document.createElement("canvas");
  var legacy = new EventTarget();
  var changes = [];
  function zoom(direction) { changes.push(direction); }
  BrainBrowser.utils.listenForZoom(owner, modern, zoom);
  BrainBrowser.utils.listenForZoom(owner, legacy, zoom);
  var old = Object.assign(new Event("mousewheel", { cancelable: true }), { wheelDelta: 120 });
  assert.ok(modern.dispatchEvent(new WheelEvent("wheel", { deltaX: 20, cancelable: true })));
  assert.notOk(modern.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, cancelable: true })));
  assert.ok(modern.dispatchEvent(old), "ignore duplicate legacy delivery");
  assert.notOk(legacy.dispatchEvent(old));
  assert.notOk(legacy.dispatchEvent(new CustomEvent("DOMMouseScroll", { detail: 3, cancelable: true })));
  owner.disposeEventModel();
  assert.ok(legacy.dispatchEvent(new CustomEvent("DOMMouseScroll", { detail: -3, cancelable: true })));
  assert.deepEqual(changes, [-1, 1, -1]);
});

QUnit.test("Pointer trackers and temporary DOM listeners have independent lifetimes", function(assert) {
  var owner = {};
  BrainBrowser.events.addEventModel(owner);
  var canvas = document.createElement("canvas");
  var mouse = BrainBrowser.utils.captureMouse(canvas, owner);
  var touches = BrainBrowser.utils.captureTouch(canvas, owner);
  var calls = 0;
  var stop = BrainBrowser.utils.listen(owner, canvas, "test", function() { calls++; }, true);
  canvas.dispatchEvent(new Event("test"));
  stop();
  stop();
  canvas.dispatchEvent(new Event("test"));
  document.dispatchEvent(new MouseEvent("mousemove", { clientX: 12 }));
  assert.strictEqual(mouse.x, 12);
  function contextMenu() {
    return canvas.dispatchEvent(new MouseEvent("contextmenu", { button: 2, cancelable: true }));
  }
  ["left", "middle", "right"].forEach(function(name, button) {
    canvas.dispatchEvent(new MouseEvent("mousedown", { button: button }));
    assert.true(mouse[name]);
    canvas.dispatchEvent(new MouseEvent("mouseup", { button: button }));
    assert.false(mouse[name]);
  });
  assert.false(contextMenu(), "the active tracker suppresses the canvas menu");
  owner.disposeEventModel();
  assert.true(contextMenu(), "the browser menu returns after disposal");
  var touch = new Event("touchstart");
  Object.defineProperty(touch, "touches", { value: [{ pageX: 4, pageY: 1 }] });
  canvas.dispatchEvent(touch);
  document.dispatchEvent(new MouseEvent("mousemove", { clientX: 25 }));
  mouse.dispose();
  touches.dispose();
  assert.strictEqual(mouse.x, 12);
  assert.strictEqual(touches.length, 0);
  assert.strictEqual(calls, 1);
});
